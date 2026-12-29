/**
 * Leaving YuhShi (registers/leave.v1.json; owner approved, 2026-12-23): hidden at once, back as it was within 30 days,
 * then really deleted, table by table (./tables.ts), with every file. What the law or safety needs is kept apart and
 * deleted when its time is up.
 */
import type { Db } from '@yuhshi/db';
import { deletedOn, leave as L, moneyBefore, safetyBefore } from '@yuhshi/registers/leave';
import { hashToken } from '../auth';
import { withdrawDrop } from '../modules/drops';
import { letterForget } from '../modules/letter';
import { notify } from '../modules/notifications';
import { sizeKey, widths } from '../modules/photos';
import { post } from '../post/send';
import { forgetPayee } from '../payouts';
import { dropAds } from '../ads';
import { leaveCampaigns } from '../campaigns';
import { leaveSurveys } from '../surveys';
import { leaveTalent } from '../talent';
import { leaveAllOrgs } from '../orgs';
import { dropDev } from '../yuhdev';
import { forgetWays } from '../renewals';
import { seal } from '../seal';
import type { AppContext } from '../server';
import { plans } from './tables';

export { barred, leavingOwner } from './join';

/** Holds the names of people who are leaving or have left, so nobody finds or takes them. Never a real person. */
export const AWAY = 'usr_00000000000000000000000000';
export type First = 'orders' | 'explore' | 'live' | 'payout' | 'staff';
type Parked = { names: Array<{ name: string; status: string }>; displayName: string | null; country: string | null; meet: boolean; videos: Array<{ id: string; v: string }>; comments: string[]; lists: string[]; courses: string[]; seller: boolean; developer?: boolean; picture: { use: string; cover_use: string } | null };
export type Leaving = { user_id: string; asked_at: string | Date; delete_at: string | Date; gone_at: string | Date | null; lang: string; parked: Parked };

/** What has to be finished before an account can go, because other people or the law depend on it. */
export async function finishFirst(ctx: AppContext, me: string): Promise<First[]> {
  const has = async (sql: string, ...more: unknown[]) => (await ctx.db.query(`${sql} LIMIT 1`, [me, ...more])).length > 0;
  const out: First[] = [];
  if (await has("SELECT 1 FROM market_orders WHERE (buyer_id = $1 OR seller_id = $1) AND money IN ('held', 'release', 'refund')")) out.push('orders');
  if (await has('SELECT 1 FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id JOIN explore_experiences e ON e.id = s.experience_id WHERE e.host_id = $1 AND p.paid AND p.user_id <> $1 AND p.removed_at IS NULL AND s.cancelled_at IS NULL AND s.ended_at IS NULL AND s.starts_at > $2', new Date(ctx.now().getTime() - 86_400_000).toISOString())) out.push('explore');
  if (await has('SELECT 1 FROM pub_streams WHERE host_id = $1 AND ended_at IS NULL UNION ALL SELECT 1 FROM go_rooms WHERE host_id = $1 AND ended_at IS NULL')) out.push('live');
  if (await has("SELECT 1 FROM points_payouts WHERE user_id = $1 AND status = 'requested' UNION ALL SELECT 1 FROM pay_payouts WHERE user_id = $1 AND status IN ('looking', 'sending')")) out.push('payout');
  if (ctx.ownerUserIds?.includes(me) || (await has('SELECT 1 FROM staff WHERE user_id = $1'))) out.push('staff');
  return out;
}

/** Hides the person everywhere and signs them out; everything that was changed is written down to be put back. */
export async function startLeaving(ctx: AppContext, me: string, lang: string): Promise<Date> {
  const now = ctx.now();
  const at = now.toISOString();
  const until = deletedOn(now);
  const told: Array<{ kind: 'event-changed' | 'explore-changed' | 'class-changed' | 'tutoring-changed'; to: string; id: string; course?: { id: string; name: string } }> = [];
  await ctx.db.transaction(async (tx) => {
    const u = (await tx.query<{ display_name: string | null; country: string | null; meet_visible: boolean }>('SELECT display_name, country, meet_visible FROM users WHERE id = $1 FOR UPDATE', [me]))[0]!;
    const picture = (await tx.query<{ use: string; cover_use: string }>('SELECT use, cover_use FROM profile_pictures WHERE user_id = $1', [me]))[0] ?? null;
    const parked: Parked = {
      names: await tx.query('SELECT name, status FROM usernames WHERE owner_id = $1', [me]), displayName: u.display_name, country: u.country, meet: u.meet_visible, picture,
      videos: await tx.query("SELECT id, visibility AS v FROM video_posts WHERE owner_id = $1 AND visibility <> 'only-me'", [me]),
      comments: (await tx.query<{ id: string }>("UPDATE video_comments SET status = 'waiting' WHERE user_id = $1 AND status = 'shown' RETURNING id", [me])).map((r) => r.id),
      lists: (await tx.query<{ id: string }>("UPDATE saved_lists SET visibility = 'private' WHERE owner_id = $1 AND visibility = 'public' RETURNING id", [me])).map((r) => r.id),
      courses: (await tx.query<{ id: string }>("UPDATE learn_courses SET status = 'closed' WHERE teacher_id = $1 AND status = 'open' RETURNING id", [me])).map((r) => r.id),
      seller: (await tx.query("UPDATE market_sellers SET paused_at = $2, paused_reason = 'leaving' WHERE user_id = $1 AND paused_at IS NULL RETURNING user_id", [me, at])).length > 0,
      developer: (await tx.query("UPDATE store_developers SET paused_at = $2, paused_reason = 'leaving' WHERE user_id = $1 AND paused_at IS NULL RETURNING user_id", [me, at])).length > 0,
    };
    await tx.query("UPDATE video_posts SET visibility = 'only-me' WHERE owner_id = $1", [me]);
    // Made the first time somebody leaves, frozen: it can never sign in.
    await tx.query('INSERT INTO users (id, created_at, frozen_at) VALUES ($1, $2, $2) ON CONFLICT (id) DO NOTHING', [AWAY, at]);
    await tx.query('UPDATE usernames SET owner_id = $2, status = \'previous\' WHERE owner_id = $1', [me, AWAY]);
    await tx.query('UPDATE users SET display_name = NULL, country = NULL, meet_visible = false WHERE id = $1', [me]);
    await tx.query("UPDATE store_developers SET paused_at = $2, paused_reason = 'leaving' WHERE user_id = $1 AND paused_at IS NULL", [me, at]);
    await tx.query("UPDATE profile_pictures SET use = 'initials', cover_use = 'none' WHERE user_id = $1", [me]);
    // Nothing renews for someone who is leaving; coming back doesn't switch it on again by itself.
    await tx.query('UPDATE pay_renewals SET is_on = false WHERE user_id = $1', [me]);
    // Meetings still to come can't wait for someone who may not return: they are cancelled, and their guests are told.
    for (const e of await tx.query<{ id: string }>('UPDATE yuh_events SET cancelled_at = $2 WHERE host_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL RETURNING id', [me, at])) for (const p of await tx.query<{ user_id: string }>('SELECT user_id FROM yuh_event_people WHERE event_id = $1 AND going_at IS NOT NULL AND user_id <> $2', [e.id, me])) told.push({ kind: 'event-changed', to: p.user_id, id: e.id });
    for (const s of await tx.query<{ id: string; experience_id: string }>('UPDATE explore_sessions SET cancelled_at = $2 WHERE cancelled_at IS NULL AND ended_at IS NULL AND experience_id IN (SELECT id FROM explore_experiences WHERE host_id = $1) RETURNING id, experience_id', [me, at])) for (const p of await tx.query<{ user_id: string }>('SELECT user_id FROM explore_people WHERE session_id = $1 AND booked_at IS NOT NULL AND user_id <> $2', [s.id, me])) told.push({ kind: 'explore-changed', to: p.user_id, id: s.experience_id });
    for (const k of await tx.query<{ id: string; course_id: string; title: string }>('UPDATE learn_classes k SET cancelled_at = $2 FROM learn_courses c WHERE c.id = k.course_id AND c.teacher_id = $1 AND k.cancelled_at IS NULL AND k.ended_at IS NULL AND k.starts_at > $2::timestamptz - interval \'3 hours\' RETURNING k.id, k.course_id, c.title', [me, at])) for (const p of await tx.query<{ user_id: string }>('SELECT user_id FROM learn_enrolments WHERE course_id = $1 AND user_id <> $2', [k.course_id, me])) told.push({ kind: 'class-changed', to: p.user_id, id: k.id, course: { id: k.course_id, name: k.title } });
    for (const l of await tx.query<{ id: string; other: string }>("UPDATE tutor_lessons SET cancelled_at = $2, cancelled_by = CASE WHEN tutor_id = $1 THEN 'tutor' ELSE 'learner' END WHERE (tutor_id = $1 OR learner_id = $1) AND booked_at IS NOT NULL AND cancelled_at IS NULL AND started_at IS NULL AND starts_at > $2 RETURNING id, CASE WHEN tutor_id = $1 THEN learner_id ELSE tutor_id END AS other", [me, at])) told.push({ kind: 'tutoring-changed', to: l.other, id: l.id });
    await tx.query('INSERT INTO account_keep_up (leaver, user_id, creator_id, at) SELECT $1, user_id, creator_id, at FROM keep_up WHERE user_id = $1 OR creator_id = $1 ON CONFLICT DO NOTHING', [me]);
    await tx.query('DELETE FROM keep_up WHERE user_id = $1 OR creator_id = $1', [me]);
    await tx.query('DELETE FROM now_queue WHERE user_id = $1', [me]);
    await tx.query('INSERT INTO account_leaving (user_id, asked_at, delete_at, lang, parked) VALUES ($1, $2, $3, $4, $5)', [me, at, until.toISOString(), lang, JSON.stringify(parked)]);
    await tx.query('UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL', [me, at]);
  });
  for (const t of told) await notify(ctx.db, { userId: t.to, kind: t.kind, subject: t.id, link: t.course ? { thing: { target: 'course', ...t.course } } : t.kind === 'tutoring-changed' ? {} : t.kind === 'event-changed' ? { eventId: t.id } : { experienceId: t.id }, now }).catch(() => undefined);
  await post(ctx, { kind: 'leaving', key: `${me}:${at}`, userId: me, lang, said: { vars: { date: `d:${until.toISOString().slice(0, 10)}` }, path: '/signin' } }).catch(() => undefined);
  return until;
}

/** Signing in within the waiting time brings everything back as it was. */
export async function comeBack(ctx: AppContext, me: string): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    const l = (await tx.query<Leaving>('DELETE FROM account_leaving WHERE user_id = $1 AND gone_at IS NULL RETURNING *', [me]))[0];
    if (!l) return false;
    const p = l.parked;
    for (const n of p.names) await tx.query('UPDATE usernames SET owner_id = $1, status = $3 WHERE name = $2 AND owner_id = $4', [me, n.name, n.status, AWAY]);
    await tx.query('UPDATE users SET display_name = $2, meet_visible = $3, country = $4 WHERE id = $1', [me, p.displayName, p.meet, p.country]);
    if (p.picture) await tx.query('UPDATE profile_pictures SET use = $2, cover_use = $3 WHERE user_id = $1', [me, p.picture.use, p.picture.cover_use]);
    for (const v of p.videos) await tx.query("UPDATE video_posts SET visibility = $3 WHERE id = $2 AND owner_id = $1 AND visibility = 'only-me'", [me, v.id, v.v]);
    await tx.query("UPDATE video_comments SET status = 'shown' WHERE id = ANY($1) AND status = 'waiting'", [p.comments]);
    await tx.query("UPDATE saved_lists SET visibility = 'public' WHERE id = ANY($1)", [p.lists]);
    await tx.query("UPDATE learn_courses SET status = 'open' WHERE id = ANY($1) AND status = 'closed'", [p.courses]);
    // Keep ups come back, except with somebody who blocked in between; with someone now leaving too, they wait for them.
    await tx.query('UPDATE account_keep_up k SET leaver = l.user_id FROM account_leaving l WHERE k.leaver = $1 AND l.gone_at IS NULL AND l.user_id IN (k.user_id, k.creator_id)', [me]);
    await tx.query('INSERT INTO keep_up (user_id, creator_id, at) SELECT k.user_id, k.creator_id, k.at FROM account_keep_up k WHERE k.leaver = $1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = k.user_id AND b.blocked_id = k.creator_id) OR (b.blocker_id = k.creator_id AND b.blocked_id = k.user_id)) ON CONFLICT DO NOTHING', [me]);
    await tx.query('DELETE FROM account_keep_up WHERE leaver = $1', [me]);
    await tx.query("UPDATE store_developers SET paused_at = NULL, paused_reason = NULL WHERE user_id = $1 AND paused_reason = 'leaving'", [me]);
    if (p.seller) await tx.query("UPDATE market_sellers SET paused_at = NULL, paused_reason = NULL WHERE user_id = $1 AND paused_reason = 'leaving'", [me]);
    if (p.developer) await tx.query("UPDATE store_developers SET paused_at = NULL, paused_reason = NULL WHERE user_id = $1 AND paused_reason = 'leaving'", [me]);
    return true;
  });
}

// ---------- Really deleting ----------

type Fk = { child: string; col: string; key: string; nullable: boolean };
let fks: Map<string, Fk[]> | null = null;
async function links(db: Db): Promise<Map<string, Fk[]>> {
  if (fks) return fks;
  const rows = await db.query<{ child: string; parent: string; col: string; key: string; notnull: boolean }>(
    `SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent, a.attname AS col, k.attname AS key, a.attnotnull AS notnull
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute k ON k.attrelid = c.confrelid AND k.attnum = c.confkey[1] WHERE c.contype = 'f'`,
  );
  fks = new Map();
  for (const r of rows) fks.set(r.parent, [...(fks.get(r.parent) ?? []), { child: r.child, col: r.col, key: r.key, nullable: !r.notnull }]);
  return fks;
}
/** Every file name inside a column: a key, a list of keys, or json whose `key`s are files. Never a title or a name someone wrote. */
export function keysIn(v: unknown): string[] {
  if (typeof v === 'string') return v ? [v] : [];
  if (Array.isArray(v)) return v.flatMap(keysIn);
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => (typeof x === 'string' ? (/key$/i.test(k) ? [x] : []) : keysIn(x)));
}
function filesOf(table: string, row: Record<string, unknown>): string[] {
  // These names are the start of one file for each size, still or piece (photos.ts, market.ts, posts.ts, pub.ts, drops.ts).
  const sizes = widths({ sizes: (row.sizes as string | null) ?? null });
  const id = String(row.id ?? '');
  if (table === 'profile_photos') return [`pending/${row.user_id}/${id}`, ...(typeof row.file_key === 'string' ? (sizes.length ? sizes.map((x) => sizeKey(row.file_key as string, x)) : [row.file_key]) : [])];
  if (table === 'market_previews') return row.storage_key ? [`${row.storage_key}in`, ...['c', 'm'].flatMap((v) => (row.kind === 'picture' ? sizes.map((x) => `${row.storage_key}${v}${x}.webp`) : [`${row.storage_key}${v}`]))] : [];
  if (table === 'store_pictures' || table === 'work_pictures' || table === 'portfolio_pictures') return [`${row.storage_key}in`, ...sizes.map((x) => `${row.storage_key}${x}.webp`)];
  const keys = (plans[table]?.files ?? []).flatMap((c) => keysIn(row[c]));
  if (table === 'store_pictures') return [`${row.storage_key}in`, ...sizes.map((x) => `${row.storage_key}${x}.webp`)];
  if (table === 'video_uploads') return keys.flatMap((k) => [k, `${k}.still`]);
  if (table === 'pub_streams') return [...keys, `pub-replays/raw/${id}.mp4`];
  // Evidence is kept only as long as the law asks, by its own rule.
  return keys.filter((k) => !k.startsWith('evidence/'));
}

/** Deletes rows and everything hanging on them. A link that may be empty is emptied: other people's rows stay. */
export async function remove(tx: Db, table: string, where: string, params: unknown[], files: Set<string>, depth = 0): Promise<void> {
  if (depth > 8) throw new Error(`Deleting ${table} goes too deep`);
  for (const fk of (await links(tx)).get(table) ?? []) {
    const inside = `${fk.col} IN (SELECT ${fk.key} FROM ${table} WHERE ${where})`;
    if (fk.nullable) await tx.query(`UPDATE ${fk.child} SET ${fk.col} = NULL WHERE ${inside}`, params);
    else await remove(tx, fk.child, inside, params, files, depth + 1);
  }
  const gone = await tx.query<Record<string, unknown>>(`DELETE FROM ${table} WHERE ${where} RETURNING *`, params);
  if (plans[table]?.files) for (const r of gone) for (const k of filesOf(table, r)) files.add(k);
}

const EVIDENCE = "status = 'escalated'";
/** Videos other people paid for: the lessons of a YuhShi Course somebody else has. */
const PAID_LESSON = 'id IN (SELECT cl.lesson_id FROM learn_course_lessons cl JOIN learn_enrolments e ON e.course_id = cl.course_id WHERE e.user_id <> $1)';
const IN_CHAT = 'id IN (SELECT attachment_id FROM chat_messages WHERE attachment_id IS NOT NULL)';

/** Deletes one account for good. Nothing here can be undone; it runs only after the waiting time. */
export async function deleteAccount(ctx: AppContext, me: string): Promise<boolean> {
  const db = ctx.db;
  const now = ctx.now();
  const l = (await db.query<Leaving>('SELECT * FROM account_leaving WHERE user_id = $1 AND gone_at IS NULL AND delete_at <= $2', [me, now.toISOString()]))[0];
  if (!l) return false;
  // Someone who signed in again has come back, even if their app never said so.
  if ((await db.query('SELECT 1 FROM sessions WHERE user_id = $1 AND created_at > $2 LIMIT 1', [me, new Date(l.asked_at).toISOString()])).length) {
    await comeBack(ctx, me);
    return false;
  }
  for (const d of await db.query<Parameters<typeof withdrawDrop>[1]>("SELECT * FROM drops WHERE starter_id = $1 AND status IN ('gathering', 'live')", [me])) await withdrawDrop(ctx, d, now);
  const u = (await db.query<{ email: string | null; phone_hash: string | null; real_name: string | null; pronunciation_key: string | null }>('SELECT email, phone_hash, real_name, pronunciation_key FROM users WHERE id = $1', [me]))[0]!;
  // The partners forget the saved ways to pay and where payouts went, too. One that doesn't answer never stops the deletion.
  await forgetWays(ctx, me).catch(() => undefined);
  await forgetPayee(ctx, me).catch(() => undefined);
  // Pieces of a YuhDrop part still being sent have no row of their own.
  const pieces: string[] = [];
  for (const p of await db.query<{ drop_id: string }>('SELECT drop_id FROM drop_people WHERE user_id = $1', [me])) for (const part of ['clear', 'cover']) for (let n = 0; n < 512 && (await ctx.files.has(`drops/${p.drop_id}/${me}/${part}/p${n}`)); n++) pieces.push(`drops/${p.drop_id}/${me}/${part}/p${n}`);
  const paid = (await Promise.all(Object.entries(plans).filter(([, p]) => p.what === 'money').map(([t, p]) => db.query(`SELECT 1 FROM ${t} WHERE ${p.who!.map((c) => `${c} = $1`).join(' OR ')} LIMIT 1`, [me])))).some((r) => r.length);
  const sealed = paid ? await seal(ctx.vault, JSON.stringify({ name: u.real_name, email: u.email, country: l.parked.country })) : null;

  const done = await db.transaction(async (tx) => {
    // Only one server deletes an account, and never one that has just come back.
    if (!(await tx.query('UPDATE account_leaving SET gone_at = $2 WHERE user_id = $1 AND gone_at IS NULL RETURNING user_id', [me, now.toISOString()])).length) return false;
    const files = new Set<string>([...pieces, ...(u.pronunciation_key ? [u.pronunciation_key] : [])]);
    await letterForget(tx, me);
    // Conversations with support they started while signed out, with the same address.
    if (u.email) await remove(tx, 'support_cases', 'user_id IS NULL AND email = $1', [u.email.toLowerCase()], files);
    // A ban outlives the account: only fingerprints of the addresses are kept.
    if ((await tx.query("SELECT 1 FROM decisions WHERE target_id = $1 AND outcome IN ('suspension', 'removal') AND reversed_at IS NULL AND (until IS NULL OR until > $2) LIMIT 1", [me, now.toISOString()])).length) {
      const until = new Date(now);
      until.setUTCFullYear(until.getUTCFullYear() + L.keeps.safetyYears);
      for (const h of [u.email ? `email:${u.email.toLowerCase()}` : null, u.phone_hash ? `phone:${u.phone_hash}` : null]) if (h) await tx.query('INSERT INTO account_bars (hash, until) VALUES ($1, $2) ON CONFLICT (hash) DO UPDATE SET until = $2', [hashToken(h), until.toISOString()]);
    }
    if (sealed) await tx.query('INSERT INTO account_kept (user_id, sealed, gone_at) VALUES ($1, $2, $3)', [me, sealed, now.toISOString()]);

    // A business they own goes on with its next admin, or closes and gives everyone their own plan back.
    await dropAds(tx, { makerId: me }, now);
    for (const h of await leaveAllOrgs(tx, me, now)) await notify(tx, { userId: h.to, kind: 'org-owner', subject: `org:${h.orgId}:owner:${now.getTime()}`, now });
    // Their own YuhDev keys end; an account they opened for a business is its owner's.
    await dropDev(tx, { userId: me }, now);
    await tx.query('UPDATE dev_accounts a SET user_id = o.owner_id FROM orgs o WHERE o.id = a.org_id AND a.user_id = $1', [me]);
    await tx.query('UPDATE dev_keys SET made_by = NULL WHERE made_by = $1', [me]);
    await leaveCampaigns(tx, me, now);
    await leaveSurveys(tx, me);
    await leaveTalent(tx, me);
    // Things other people have: they stay, without the person.
    await tx.query("UPDATE market_listings SET state = 'removed', taken_down_at = COALESCE(taken_down_at, $2) WHERE owner_id = $1", [me, now.toISOString()]);
    await remove(tx, 'market_listings', 'owner_id = $1 AND NOT EXISTS (SELECT 1 FROM market_owned o WHERE o.listing_id = market_listings.id AND o.user_id <> $1)', [me], files);
    // YuhDrop: a YuhGlint or YuhYarn cut from a drop that shows this person clearly is taken down, as Remove me does (M2).
    await tx.query("UPDATE video_posts SET status = 'removed', rule = 'yuhdrop-remove-me', reason = 'Someone shown in it removed themselves from its YuhDrop.', removed_at = $2 WHERE id IN (SELECT video_id FROM drop_cuts WHERE $1 = ANY(people)) AND status <> 'removed'", [me, now.toISOString()]);
    // YuhStore: an app nobody else has goes; another one stops for everyone, and those who have it read why.
    await remove(tx, 'store_apps', 'owner_id = $1 AND NOT EXISTS (SELECT 1 FROM store_installs i WHERE i.app_id = store_apps.id AND i.user_id <> $1 AND i.removed_at IS NULL)', [me], files);
    for (const a of await tx.query<Record<string, unknown>>('SELECT * FROM store_apps WHERE owner_id = $1', [me])) {
      for (const k of filesOf('store_apps', a)) files.add(k);
      await tx.query("UPDATE store_apps SET off_at = COALESCE(off_at, $2), off_reason = 'Its developer has left YuhShi.', picked_at = NULL, secret_hash = NULL, code_key = NULL, live = live - 'code_key', about = '', address = NULL, returns = '{}' WHERE id = $1", [a.id, now.toISOString()]);
      await tx.query('DELETE FROM store_keys WHERE app_id = $1', [a.id]);
    }
    // YuhWork: open questions close; the other person keeps agreed work, and only what was handed over.
    await tx.query("UPDATE work_jobs SET state = 'closed', closed_why = CASE WHEN buyer_id = $1 THEN 'by-buyer' ELSE 'by-seller' END WHERE (buyer_id = $1 OR seller_id = $1) AND state NOT IN ('done', 'closed')", [me]);
    await remove(tx, 'work_files', 'owner_id = $1 AND delivery_id IS NULL AND NOT with_brief', [me], files);
    await remove(tx, 'work_services', 'owner_id = $1 AND NOT EXISTS (SELECT 1 FROM work_jobs j WHERE j.service_id = work_services.id)', [me], files);
    await remove(tx, 'work_pictures', 'service_id IN (SELECT id FROM work_services WHERE owner_id = $1)', [me], files);
    await tx.query("UPDATE work_services SET state = 'removed', live = NULL, title = '', about = '', languages = '{}', pictures = '{}', decline_reason = NULL WHERE owner_id = $1", [me]);
    await remove(tx, 'learn_courses', 'teacher_id = $1 AND NOT EXISTS (SELECT 1 FROM learn_enrolments e WHERE e.course_id = learn_courses.id AND e.user_id <> $1)', [me], files);
    await tx.query("UPDATE learn_courses SET status = 'closed', about = NULL WHERE teacher_id = $1", [me]);
    await remove(tx, 'tutor_offers', 'tutor_id = $1 AND NOT EXISTS (SELECT 1 FROM tutor_lessons l WHERE l.offer_id = tutor_offers.id AND l.learner_id <> $1)', [me], files);
    await tx.query("UPDATE tutor_offers SET closed_at = COALESCE(closed_at, $2), about = '' WHERE tutor_id = $1", [me, now.toISOString()]);
    await tx.query('UPDATE explore_experiences SET closed_at = COALESCE(closed_at, $2), about = NULL, place = NULL WHERE host_id = $1', [me, now.toISOString()]);
    await remove(tx, 'explore_experiences', 'host_id = $1 AND NOT EXISTS (SELECT 1 FROM explore_sessions s JOIN explore_people p ON p.session_id = s.id WHERE s.experience_id = explore_experiences.id AND p.user_id <> $1)', [me], files);
    for (const s of await tx.query<{ id: string }>('SELECT id FROM yuh_spaces WHERE founder_id = $1 AND deleted_at IS NULL', [me])) {
      const next = (await tx.query<{ user_id: string }>("SELECT m.user_id FROM yuh_space_members m WHERE m.space_id = $1 AND m.user_id <> $2 AND NOT EXISTS (SELECT 1 FROM account_leaving a WHERE a.user_id = m.user_id) ORDER BY (m.role IN ('member', 'guest')), m.joined_at LIMIT 1", [s.id, me]))[0]?.user_id;
      if (next) {
        await tx.query('UPDATE yuh_space_members SET role = (SELECT role FROM yuh_space_members WHERE space_id = $1 AND user_id = $3) WHERE space_id = $1 AND user_id = $2', [s.id, next, me]);
        await tx.query('UPDATE yuh_spaces SET founder_id = $2 WHERE id = $1', [s.id, next]);
      } else await tx.query('UPDATE yuh_spaces SET deleted_at = $2, about = NULL WHERE id = $1', [s.id, now.toISOString()]);
    }
    await tx.query("UPDATE kin_posts SET body = '', deleted_at = COALESCE(deleted_at, $2) WHERE author_id = $1", [me, now.toISOString()]);
    await remove(tx, 'kin_posts', 'author_id = $1 AND NOT EXISTS (SELECT 1 FROM kin_replies r WHERE r.post_id = kin_posts.id AND r.author_id <> $1)', [me], files);
    await tx.query("UPDATE yuh_space_discussions SET body = '' WHERE author_id = $1", [me]);
    await remove(tx, 'yuh_space_discussions', 'author_id = $1 AND NOT EXISTS (SELECT 1 FROM yuh_space_replies r WHERE r.discussion_id = yuh_space_discussions.id AND r.author_id <> $1)', [me], files);
    for (const p of await tx.query<Record<string, unknown>>('SELECT * FROM drop_people WHERE user_id = $1', [me])) for (const k of filesOf('drop_people', p)) files.add(k);
    await tx.query("UPDATE drop_people SET answer = CASE WHEN answer = 'starter' THEN answer ELSE 'removed' END, clear_key = NULL, cover_key = NULL, country = NULL WHERE user_id = $1", [me]);

    // As with Remove Me: cuts from a YuhDrop that show this person clearly come down too.
    await tx.query("UPDATE video_posts SET status = 'removed', rule = 'yuhdrop-remove-me', reason = 'Someone shown in it removed themselves from its YuhDrop.', removed_at = $2 WHERE status <> 'removed' AND owner_id <> $1 AND id IN (SELECT video_id FROM drop_cuts WHERE $1 = ANY(people))", [me, now.toISOString()]);
    // Files: everything except what someone else keeps, or evidence.
    await remove(tx, 'video_posts', `owner_id = $1 AND NOT (${EVIDENCE}) AND NOT (${PAID_LESSON})`, [me], files);
    await tx.query('UPDATE video_posts SET description = NULL, card = NULL, place = NULL, country = NULL WHERE owner_id = $1', [me]);
    await remove(tx, 'profile_photos', `user_id = $1 AND NOT (${EVIDENCE}) AND exchange_id IS NULL AND NOT (${IN_CHAT})`, [me], files);
    await remove(tx, 'media_items', `owner_id = $1 AND NOT (${EVIDENCE}) AND exchange_id IS NULL AND NOT (${IN_CHAT})`, [me], files);

    // Every table that is simply theirs.
    for (const [t, p] of Object.entries(plans)) if (p.what === 'delete') await remove(tx, t, p.who!.map((c) => `${c} = $1`).join(' OR '), [me], files);

    // What stays never loses a file it still needs.
    for (const t of ['video_posts', 'profile_photos', 'media_items', 'market_listings', 'store_apps']) for (const r of await tx.query<Record<string, unknown>>(`SELECT * FROM ${t} WHERE ${plans[t]!.who![0]} = $1`, [me])) for (const k of filesOf(t, r)) files.delete(k);
    if (files.size) await tx.query('INSERT INTO account_files (key) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [[...files]]);

    // The account itself: every column emptied, also ones added after this was written.
    const cols = await tx.query<{ c: string; n: string; d: string | null }>("SELECT column_name AS c, is_nullable AS n, column_default AS d FROM information_schema.columns WHERE table_name = 'users' AND table_schema = 'public' AND column_name NOT IN ('id', 'created_at', 'frozen_at')");
    await tx.query(`UPDATE users SET frozen_at = $2, ${cols.map((x) => (x.n === 'YES' ? `${x.c} = NULL` : `${x.c} = DEFAULT`)).join(', ')} WHERE id = $1`, [me, now.toISOString()]);
    await tx.query("UPDATE account_leaving SET parked = jsonb_build_object('names', parked->'names') WHERE user_id = $1", [me]);
    return true;
  });
  if (done && u.email) await post(ctx, { kind: 'left', to: u.email, lang: l.lang, said: {} }).catch(() => undefined);
  return done;
}

/** Every ten minutes: accounts whose waiting time is over, files still to remove, and kept records whose time is up. */
export async function sweepLeaving(ctx: AppContext): Promise<{ deleted: number; files: number }> {
  const db = ctx.db;
  const now = ctx.now();
  let deleted = 0;
  for (const r of await db.query<{ user_id: string }>('SELECT user_id FROM account_leaving WHERE gone_at IS NULL AND delete_at <= $1 ORDER BY delete_at LIMIT 20', [now.toISOString()])) if (await deleteAccount(ctx, r.user_id)) deleted++;
  let files = 0;
  for (const f of await db.query<{ key: string }>('SELECT key FROM account_files LIMIT 1000')) {
    // Storage that is down is asked again next time; the name stays until the file is gone.
    if (!(await ctx.files.remove(f.key).then(() => true, () => false))) continue;
    await db.query('DELETE FROM account_files WHERE key = $1', [f.key]);
    files++;
  }
  // Kept records of deleted accounts, once the law or safety no longer needs them.
  const gone = 'IN (SELECT user_id FROM account_leaving WHERE gone_at IS NOT NULL)';
  const old = new Set<string>();
  await db.transaction(async (tx) => {
    for (const [t, p] of Object.entries(plans)) {
      if ((p.what !== 'money' && p.what !== 'safety')) continue;
      const before = p.what === 'money' ? moneyBefore(now) : safetyBefore(now);
      // A record between two people stays while the other one is still here; the deleted one is only an id in it.
      await remove(tx, t, `${p.at} < $1 AND ${p.who!.map((c) => `(${c} IS NULL OR ${c} ${gone})`).join(' AND ')} AND (${p.who!.map((c) => `${c} IS NOT NULL`).join(' OR ')})`, [before.toISOString()], old);
    }
    // Small reports that are finished aren't worth keeping once the person they were about is gone.
    const small = await tx.query<{ id: string }>(`SELECT r.id FROM reports r LEFT JOIN decisions d ON d.report_id = r.id WHERE r.status = 'decided' AND r.queue <> 'urgent' AND ((r.target_id ${gone} AND COALESCE(d.outcome, '') NOT IN ('suspension', 'removal')) OR (r.reporter_id ${gone} AND COALESCE(d.outcome, 'no-breach') = 'no-breach'))`);
    if (small.length) {
      const ids = small.map((r) => r.id);
      await remove(tx, 'decisions', 'report_id = ANY($1)', [ids], old);
      await remove(tx, 'reports', 'id = ANY($1)', [ids], old);
    }
    // Evidence goes with the safety time too.
    for (const [t, c] of [['video_posts', 'created_at'], ['profile_photos', 'created_at'], ['media_items', 'stored_at']] as const) {
      const own = plans[t]!.who![0]!;
      for (const r of await tx.query<Record<string, unknown>>(`SELECT * FROM ${t} WHERE ${EVIDENCE} AND ${own} ${gone} AND ${c} < $1`, [safetyBefore(now).toISOString()])) for (const k of [r.storage_key, r.file_key, ...keysIn(r.copies)]) if (typeof k === 'string') old.add(k);
      await remove(tx, t, `${EVIDENCE} AND ${own} ${gone} AND ${c} < $1`, [safetyBefore(now).toISOString()], old);
    }
    if (old.size) await tx.query('INSERT INTO account_files (key) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [[...old]]);
    await tx.query('DELETE FROM account_kept WHERE gone_at < $1', [moneyBefore(now).toISOString()]);
    await tx.query('DELETE FROM account_bars WHERE until < $1', [now.toISOString()]);
    await tx.query("DELETE FROM usernames u USING account_leaving a WHERE u.owner_id = $2 AND a.gone_at < $1 AND a.parked->'names' @> jsonb_build_array(jsonb_build_object('name', u.name))", [safetyBefore(now).toISOString(), AWAY]);
  });
  return { deleted, files };
}

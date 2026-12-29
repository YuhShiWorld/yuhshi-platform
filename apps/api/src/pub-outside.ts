/**
 * Also live on (registers/live-elsewhere.v1.json; Master Blueprint L22): a Public YuhPub that also goes out on the
 * host's own accounts elsewhere. YuhShi's recorder (LiveKit Egress) opens YuhShi's own page of the live, once tall and
 * once wide as needed, and sends that picture to every place chosen. Who may be seen there is told to that page through
 * the room's own note: the host, and people on screen who said yes to it. Stream keys are sealed and leave with the live.
 */
import { randomBytes } from 'node:crypto';
import { hostOf, liveElsewhere as L, LIVE_ACCOUNTS, type LiveAccount, type LiveShape, type OutsideNote, type OutsideProblem, type OutsideState } from '@yuhshi/registers/live-elsewhere';
import { appOrigin } from './auth';
import { people } from './modules/posts';
import { roomPass, roomServer } from './modules/rooms';
import { freshTokens, type Link } from './modules/share-direct';
import { publicHost } from './safe-fetch';
import { seal, unseal } from './seal';
import type { AppContext } from './server';
import { PlatformError, type Tokens } from './share/accounts';
import { endLive, liveAllowed, startLive } from './share/live';

export type Outside = {
  id: string; stream_id: string; user_id: string; place: string; name: string; shape: LiveShape; state: OutsideState; sealed: string | null; host: string | null; remote_id: string | null;
  link: string | null; egress_id: string | null; problem: string | null; closing_at: string | Date | null; checked_at: string | Date | null; created_at: string | Date; live_at: string | Date | null; ended_at: string | Date | null;
};
export type Wanted = { place: string; name: string; shape: LiveShape; url?: string };
const CHECK_MS = 5_000;
const pubRoom = (id: string) => `pub-${id}`;
const isAccount = (x: string): x is LiveAccount => (LIVE_ACCOUNTS as string[]).includes(x);
const cut = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 200);

const usernameOf = async (ctx: AppContext, id: string) => (await people(ctx.db, [id], ctx.now())).get(id)?.username ?? null;

/** One signed call to the room server or its recorder. Null when it can't be reached or says no. */
async function call<T>(ctx: AppContext, service: 'Egress' | 'RoomService', method: string, room: string, grants: Record<string, unknown>, body: Record<string, unknown>): Promise<T | null> {
  const s = await roomServer(ctx);
  if (!s?.api) return null;
  const { token } = roomPass({ key: s.key, secret: s.secret, identity: 'yuhshi-api', room, grants, now: ctx.now(), minutes: 1 });
  try {
    const r = await ctx.httpFetch(`${s.api}/twirp/livekit.${service}/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}
type Result = { url?: string; status?: string; error?: string };
type Egress = { egress_id?: string; egressId?: string; status?: string; error?: string; stream_results?: Result[]; streamResults?: Result[] };
const egress = <T = Egress>(ctx: AppContext, method: 'StartRoomCompositeEgress' | 'UpdateStream' | 'StopEgress' | 'ListEgress', streamId: string, body: Record<string, unknown>) => call<T>(ctx, 'Egress', method, pubRoom(streamId), { roomRecord: true }, body);

/** Makes the room before anyone is in it, so the recorder can be asked for it. Safe when it is already there. */
export const openPubRoom = (ctx: AppContext, streamId: string) => call(ctx, 'RoomService', 'CreateRoom', pubRoom(streamId), { roomCreate: true }, { name: pubRoom(streamId) });

const openRows = (ctx: AppContext, streamId: string) => ctx.db.query<Outside>('SELECT * FROM pub_outside WHERE stream_id = $1 AND ended_at IS NULL ORDER BY created_at, id', [streamId]);

/** Tells YuhShi's outside page who may be seen and heard, and when to close. Nobody is shown while this can't be told. */
export async function tellOutside(ctx: AppContext, streamId: string, closing = false): Promise<boolean> {
  if (!closing && !(await openRows(ctx, streamId)).length) return false;
  const s = (await ctx.db.query<{ host_id: string }>('SELECT host_id FROM pub_streams WHERE id = $1', [streamId]))[0];
  if (!s) return false;
  const guests = (await ctx.db.query<{ user_id: string }>('SELECT user_id FROM pub_people WHERE stream_id = $1 AND user_id <> $2 AND on_screen AND outside_ok AND left_at IS NULL AND removed_at IS NULL ORDER BY joined_at', [streamId, s.host_id])).map((r) => r.user_id);
  const seen = await people(ctx.db, [s.host_id, ...guests], ctx.now());
  const countries = [...new Set([s.host_id, ...guests].map((id) => seen.get(id)?.country).filter((c): c is string => !!c))];
  const outside: OutsideNote = { shown: closing ? [] : [s.host_id, ...guests], username: seen.get(s.host_id)?.username ?? null, countries, ...(closing ? { closing: true } : {}) };
  return (await call(ctx, 'RoomService', 'UpdateRoomMetadata', pubRoom(streamId), { roomAdmin: true }, { room: pubRoom(streamId), metadata: JSON.stringify({ outside }) })) !== null;
}

async function linkOf(ctx: AppContext, userId: string, account: string): Promise<Link | null> {
  return (await ctx.db.query<Link>('SELECT user_id, account, external_id, handle, sealed, state, expires_at FROM share_links WHERE user_id = $1 AND account = $2', [userId, account]))[0] ?? null;
}
/** The connection's tokens when it can be used now; asking the platform for new ones may find it needs a new sign-in. */
export async function liveTokens(ctx: AppContext, userId: string, account: LiveAccount): Promise<{ state: 'off' | 'again' | 'allow' | 'ready'; handle: string | null; tokens: Tokens | null }> {
  const l = await linkOf(ctx, userId, account);
  if (!l) return { state: 'off', handle: null, tokens: null };
  if (l.state !== 'on') return { state: 'again', handle: l.handle, tokens: null };
  try {
    const t = await freshTokens(ctx, l);
    if (!t) return { state: 'again', handle: l.handle, tokens: null };
    return { state: liveAllowed(account, t) ? 'ready' : 'allow', handle: l.handle, tokens: t };
  } catch {
    return { state: 'again', handle: l.handle, tokens: null };
  }
}

const failed = (ctx: AppContext, id: string, problem: string) =>
  ctx.db.query("UPDATE pub_outside SET state = 'failed', problem = $2, sealed = NULL, ended_at = $3 WHERE id = $1 AND ended_at IS NULL", [id, cut(problem), ctx.now().toISOString()]);
const NOT_STARTED: OutsideProblem = 'not-started';

/** Starts every place asked for: first at the platform, then one picture for each shape. */
export async function startOutside(ctx: AppContext, s: { id: string; host_id: string; title: string | null }, wanted: Wanted[]): Promise<void> {
  const now = ctx.now();
  const title = (s.title || `@${(await usernameOf(ctx, s.host_id)) ?? 'yuhshi'}`).slice(0, 100);
  await openPubRoom(ctx, s.id);
  // An address that is already on is never sent to twice.
  const on = new Set((await Promise.all((await openRows(ctx, s.id)).map((r) => (r.sealed ? unseal(ctx.vault, r.sealed) : null)))).filter(Boolean));
  wanted = wanted.filter((x, i) => !x.url || (!on.has(x.url) && wanted.findIndex((y) => y.url === x.url) === i));
  const ready: { id: string; shape: LiveShape; url: string }[] = [];
  await Promise.all(
    wanted.map(async (w) => {
      const id = `pbo_${randomBytes(12).toString('base64url')}`;
      const made = await ctx.db.query('INSERT INTO pub_outside (id, stream_id, user_id, place, name, shape, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id', [id, s.id, s.host_id, w.place, w.name, w.shape, now.toISOString()]);
      if (!made.length) return;
      let url = w.url;
      if (!w.url && isAccount(w.place)) {
        try {
          const t = await liveTokens(ctx, s.host_id, w.place);
          if (t.state !== 'ready' || !t.tokens) return void (await failed(ctx, id, 'connect'));
          const at = await startLive(w.place, ctx.httpFetch, t.tokens, title, now);
          url = at.url;
          await ctx.db.query('UPDATE pub_outside SET remote_id = $2, link = $3 WHERE id = $1', [id, at.remoteId, at.link]);
        } catch (e) {
          return void (await failed(ctx, id, e instanceof PlatformError ? (e.signInAgain ? 'connect' : e.message) : 'unreachable'));
        }
      }
      const host = url ? hostOf(url) : null;
      if (!url || !host || !(await publicHost(host))) return void (await failed(ctx, id, 'address'));
      await ctx.db.query('UPDATE pub_outside SET sealed = $2, host = $3 WHERE id = $1', [id, await seal(ctx.vault, url), host]);
      ready.push({ id, shape: w.shape, url });
    }),
  );
  if (!ready.length) return;
  // Who may be seen is told before any picture goes out.
  if (!(await tellOutside(ctx, s.id))) {
    for (const r of ready) await stopOne(ctx, r.id, 'failed', NOT_STARTED);
    return;
  }
  for (const shape of ['tall', 'wide'] as const) {
    const mine = ready.filter((r) => r.shape === shape);
    if (!mine.length) continue;
    const urls = mine.map((r) => r.url);
    const running = (await ctx.db.query<{ egress_id: string }>("SELECT egress_id FROM pub_outside WHERE stream_id = $1 AND shape = $2 AND egress_id IS NOT NULL AND ended_at IS NULL LIMIT 1", [s.id, shape]))[0]?.egress_id;
    let ref = running && (await egress(ctx, 'UpdateStream', s.id, { egress_id: running, add_output_urls: urls })) ? running : null;
    if (!ref) {
      const size = L.shapes[shape];
      const e = await egress(ctx, 'StartRoomCompositeEgress', s.id, {
        room_name: pubRoom(s.id),
        layout: shape,
        custom_base_url: `${appOrigin(ctx.siteOrigin)}/live-out`,
        advanced: { width: size.width, height: size.height, framerate: L.video.framesPerSecond, video_codec: 'H264_MAIN', video_bitrate: L.video.kbps, audio_codec: 'AAC', audio_bitrate: L.video.audioKbps, key_frame_interval: L.video.keyFrameSeconds },
        stream_outputs: [{ protocol: 'RTMP', urls }],
      });
      ref = e?.egress_id ?? e?.egressId ?? null;
    }
    const kept = ref ? await ctx.db.query<{ id: string }>('UPDATE pub_outside SET egress_id = $2 WHERE id = ANY($1) AND ended_at IS NULL RETURNING id', [mine.map((r) => r.id), ref]) : [];
    if (!ref) for (const r of mine) await stopOne(ctx, r.id, 'failed', NOT_STARTED);
    // The live ended while this was starting: nothing stays on.
    else if (!kept.length && !running) await egress(ctx, 'StopEgress', s.id, { egress_id: ref });
  }
  const still = await ctx.db.query('SELECT 1 FROM pub_streams WHERE id = $1 AND ended_at IS NULL', [s.id]);
  if (!still.length) await stopOutside(ctx, s.id);
}

/** Ends one place at the platform and forgets its key. */
async function close(ctx: AppContext, o: Outside, state: OutsideState = 'ended', problem: string | null = null): Promise<void> {
  const done = await ctx.db.query("UPDATE pub_outside SET state = $2, problem = $3, sealed = NULL, ended_at = $4 WHERE id = $1 AND ended_at IS NULL RETURNING id", [o.id, state, problem, ctx.now().toISOString()]);
  if (!done.length || !o.remote_id || !isAccount(o.place)) return;
  try {
    const t = await liveTokens(ctx, o.user_id, o.place);
    if (t.tokens) await endLive(o.place, ctx.httpFetch, t.tokens, o.remote_id);
  } catch {
    // It ends there by itself once the picture stops.
  }
}

/** Takes one place off while the YuhPub goes on. */
export async function stopOne(ctx: AppContext, id: string, state: OutsideState = 'ended', problem: string | null = null): Promise<void> {
  const o = (await ctx.db.query<Outside>('SELECT * FROM pub_outside WHERE id = $1 AND ended_at IS NULL', [id]))[0];
  if (!o) return;
  if (o.egress_id) {
    const others = (await openRows(ctx, o.stream_id)).filter((x) => x.id !== o.id && x.egress_id === o.egress_id);
    const url = o.sealed ? await unseal(ctx.vault, o.sealed) : null;
    // The picture must stop there even if this one place can't be taken off by itself.
    if (!others.length) await egress(ctx, 'StopEgress', o.stream_id, { egress_id: o.egress_id });
    else if (!url || !(await egress(ctx, 'UpdateStream', o.stream_id, { egress_id: o.egress_id, remove_output_urls: [url] }))) {
      await egress(ctx, 'StopEgress', o.stream_id, { egress_id: o.egress_id });
      for (const x of others) await close(ctx, x, 'failed', NOT_STARTED);
    }
  }
  await close(ctx, o, state, problem);
}

/** Stops every copy now, without the closing: a live stopped for safety, a host who went away, or after the closing. */
export async function stopOutside(ctx: AppContext, streamId: string): Promise<void> {
  const rows = await openRows(ctx, streamId);
  await Promise.all([...new Set(rows.map((r) => r.egress_id).filter((x): x is string => !!x))].map((id) => egress(ctx, 'StopEgress', streamId, { egress_id: id })));
  await Promise.all(rows.map((r) => close(ctx, r)));
}

/**
 * The host ended the live: the outside page leaves the camera at once and plays the closing, then everything stops.
 * True while the closing plays, so the room is taken away only after it; `done` takes it away.
 */
export async function closeOutside(ctx: AppContext, streamId: string, done: () => Promise<unknown>): Promise<boolean> {
  const rows = await openRows(ctx, streamId);
  if (!rows.some((r) => r.egress_id) || !(await tellOutside(ctx, streamId, true))) {
    await stopOutside(ctx, streamId);
    return false;
  }
  await ctx.db.query('UPDATE pub_outside SET closing_at = $2 WHERE stream_id = $1 AND ended_at IS NULL', [streamId, ctx.now().toISOString()]);
  // The sweep does the same a little later, should this server go away meanwhile.
  setTimeout(() => void stopOutside(ctx, streamId).then(done).catch(() => undefined), L.closingSeconds * 1000).unref();
  return true;
}

/** How each place is doing, asked of the recorder. */
export async function checkOutside(ctx: AppContext, streamId: string, force = false): Promise<void> {
  const now = ctx.now();
  const rows = (await openRows(ctx, streamId)).filter((r) => r.egress_id);
  if (!rows.length || (!force && rows.every((r) => r.checked_at && now.getTime() - new Date(r.checked_at).getTime() < CHECK_MS))) return;
  const list = await egress<{ items?: Egress[] }>(ctx, 'ListEgress', streamId, { room_name: pubRoom(streamId) });
  if (!list) return;
  await ctx.db.query('UPDATE pub_outside SET checked_at = $2 WHERE stream_id = $1 AND ended_at IS NULL', [streamId, now.toISOString()]);
  for (const e of list.items ?? []) {
    const mine = rows.filter((r) => r.egress_id === (e.egress_id ?? e.egressId));
    const results = [...(e.stream_results ?? e.streamResults ?? [])];
    const over = /COMPLETE|FAILED|ABORTED|LIMIT/.test(e.status ?? '');
    for (const o of mine) {
      // The recorder hides the key in what it says, so a place is known by its machine; two on one machine by their order.
      const i = results.findIndex((x) => hostOf(x.url ?? '') === o.host);
      const r = i >= 0 ? results.splice(i, 1)[0]! : null;
      if (r?.status === 'FAILED') await stopOne(ctx, o.id, 'failed', 'not-taken');
      else if (over || r?.status === 'FINISHED') await close(ctx, o, o.state === 'live' ? 'ended' : 'failed', o.state === 'live' ? null : NOT_STARTED);
      else if (r?.status === 'ACTIVE' && o.state === 'starting') await ctx.db.query("UPDATE pub_outside SET state = 'live', live_at = $2 WHERE id = $1 AND state = 'starting' AND ended_at IS NULL", [o.id, now.toISOString()]);
    }
  }
}

/** Every minute: how they are doing, what should have ended, and what is old enough to go. */
export async function sweepOutside(ctx: AppContext): Promise<{ stopped: number; gone: number }> {
  const now = ctx.now().getTime();
  const rows = await ctx.db.query<{ stream_id: string; over: boolean; closing_at: string | Date | null }>(
    'SELECT o.stream_id, bool_or(s.ended_at IS NOT NULL) AS over, max(o.closing_at) AS closing_at FROM pub_outside o JOIN pub_streams s ON s.id = o.stream_id WHERE o.ended_at IS NULL GROUP BY o.stream_id LIMIT 200',
  );
  let stopped = 0;
  for (const r of rows) {
    if (!r.over) await checkOutside(ctx, r.stream_id);
    else if (!r.closing_at || now - new Date(r.closing_at).getTime() >= L.closingSeconds * 1000) {
      await stopOutside(ctx, r.stream_id);
      await call(ctx, 'RoomService', 'DeleteRoom', pubRoom(r.stream_id), { roomCreate: true }, { room: pubRoom(r.stream_id) });
      stopped += 1;
    }
  }
  const slow = new Date(now - L.startMinutes * 60_000).toISOString();
  for (const o of await ctx.db.query<{ id: string }>("SELECT id FROM pub_outside WHERE state = 'starting' AND ended_at IS NULL AND created_at < $1 LIMIT 200", [slow])) await stopOne(ctx, o.id, 'failed', NOT_STARTED);
  const gone = await ctx.db.query('DELETE FROM pub_outside WHERE ended_at < $1 RETURNING id', [new Date(now - L.keptDays * 86_400_000).toISOString()]);
  return { stopped, gone: gone.length };
}

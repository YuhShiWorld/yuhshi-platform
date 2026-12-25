/**
 * Recording a YuhEvent (registers/events.v1.json extras.recording), part of YuhAddon Event Extras: the room server's
 * recorder (LiveKit Egress) writes the room as people see it into YuhShi's media storage. It is asked whether it is done,
 * then the file is checked like every video before anyone sees it: cleaned on disk, its pictures through the image scan,
 * its sound through the copyright check.
 */
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { endsBy, events as E } from '@yuhshi/registers/events';
import { putPath, saveTo, sizeOf } from './large-files';
import { decidePhoto } from './modules/photos';
import { checkSound } from './modules/rights';
import { roomPass, roomServer } from './modules/rooms';
import { scanVideoFile } from './modules/videos';
import type { AppContext } from './server';
import { intakeFile, longRunMs } from './video';

const DAY = 86_400_000;
const R = E.extras.recording;
export type RecordingStatus = 'recording' | 'checking' | 'ready' | 'removed' | 'escalated' | 'failed' | 'deleted';
type Rec = { id: string; host_id: string; starts_at: string | Date; minutes: number; ended_at: string | Date | null; cancelled_at: string | Date | null; recording_ref: string | null; recording_key: string | null; recording_tries: number };
const REC = 'id, host_id, starts_at, minutes, ended_at, cancelled_at, recording_ref, recording_key, recording_tries';
const rawKey = (id: string) => `event-recordings/raw/${id}.mp4`;

type Info = { egress_id?: string; egressId?: string; status?: string | number; file_results?: { filename?: string }[]; fileResults?: { filename?: string }[] };
/** One call to the room server's recorder, signed like every other room server call. Null when it can't be reached. */
async function recorder<T>(ctx: AppContext, method: 'StartRoomCompositeEgress' | 'StopEgress' | 'ListEgress', room: string, body: Record<string, unknown>): Promise<T | null> {
  const s = await roomServer(ctx);
  if (!s?.api) return null;
  const { token } = roomPass({ key: s.key, secret: s.secret, identity: 'yuhshi-api', room, grants: { roomRecord: true }, now: ctx.now(), minutes: 1 });
  try {
    const r = await ctx.httpFetch(`${s.api}/twirp/livekit.Egress/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** The host opened the room: starts the recorder once. */
export async function startRecording(ctx: AppContext, eventId: string, room: string): Promise<void> {
  const r = await recorder<Info>(ctx, 'StartRoomCompositeEgress', room, { room_name: room, layout: R.layout, file_outputs: [{ file_type: 'MP4', filepath: rawKey(eventId) }] });
  const ref = r?.egress_id ?? r?.egressId;
  if (!ref) return;
  const kept = await ctx.db.query("UPDATE yuh_events SET recording_ref = $2, recording_status = 'recording' WHERE id = $1 AND recording_ref IS NULL RETURNING id", [eventId, ref]);
  // Opened twice at the same moment: only one recorder stays.
  if (!kept.length) await recorder(ctx, 'StopEgress', room, { egress_id: ref });
}
/** The event ended: the recorder stops, and a recording that never started says so. */
export async function stopRecording(ctx: AppContext, eventId: string, room: string): Promise<void> {
  const e = (await ctx.db.query<{ recording_ref: string | null; record: boolean }>('SELECT recording_ref, record FROM yuh_events WHERE id = $1', [eventId]))[0];
  if (e?.recording_ref) await recorder(ctx, 'StopEgress', room, { egress_id: e.recording_ref });
  else if (e?.record) await ctx.db.query("UPDATE yuh_events SET recording_status = 'failed' WHERE id = $1 AND recording_status IS NULL", [eventId]);
}
/** Takes a recording away for good. */
export async function dropRecording(ctx: AppContext, eventId: string): Promise<void> {
  const e = (await ctx.db.query<{ recording_key: string | null }>("UPDATE yuh_events SET recording_status = 'deleted', recording_until = NULL, recording_shared = false WHERE id = $1 RETURNING recording_key", [eventId]))[0];
  if (e?.recording_key) await ctx.files.remove(e.recording_key);
  await ctx.files.remove(rawKey(eventId));
  await ctx.db.query('UPDATE yuh_events SET recording_key = NULL WHERE id = $1', [eventId]);
}

/** Whether this person may watch an event's recording: its host, or, once shared, those who were going or had a ticket. */
export async function mayWatch(db: Db, e: { id: string; host_id: string; recording_status: string | null; recording_shared: boolean }, userId: string): Promise<boolean> {
  if (e.recording_status !== 'ready') return false;
  if (e.host_id === userId) return true;
  return e.recording_shared && (await db.query('SELECT 1 FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 AND removed_at IS NULL AND (going_at IS NOT NULL OR attended)', [e.id, userId])).length > 0;
}

async function check(ctx: AppContext, e: Rec, scanner: ImageScanner): Promise<'done' | 'later'> {
  const raw = e.recording_key!;
  const bytes = await sizeOf(ctx.files, raw);
  if (!bytes) return 'later';
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-event-'));
  try {
    const src = join(dir, 'in');
    if (!(await saveTo(ctx.files, raw, src))) return 'later';
    const slow = longRunMs(bytes);
    const seen = await intakeFile(src, 'video/mp4', { maxSeconds: (Math.max(...E.minutes) + E.graceMinutesAfter + E.hostOpensMinutesBefore) * 60 + 120, minSidePx: 144, maxSidePx: 4096 }, dir, slow);
    if (!seen.ok) return 'later';
    const labels = await scanVideoFile(scanner, seen.cleanPath, 'video/mp4', seen.info, slow);
    if (!labels) return 'later';
    const d = decidePhoto(labels);
    if (d.status === 'shown') {
      const key = `event-recordings/${e.host_id}/${e.id}.mp4`;
      await putPath(ctx.files, key, seen.cleanPath, 'video/mp4');
      await checkSound(ctx.db, ctx.now(), e.id, e.host_id, seen.print);
      await ctx.db.query("UPDATE yuh_events SET recording_status = 'ready', recording_key = $2, recording_seconds = $3, recording_until = $4, recording_bytes = $5 WHERE id = $1", [e.id, key, Math.round(seen.info.seconds), new Date(ctx.now().getTime() + R.keptDays * DAY).toISOString(), (await stat(seen.cleanPath)).size]);
    } else {
      // Escalated: kept only as evidence, as for every video.
      if (d.status === 'escalated') await putPath(ctx.files, `evidence/${e.host_id}/${e.id}`, src, 'application/octet-stream');
      await ctx.db.query('UPDATE yuh_events SET recording_status = $2, recording_key = NULL WHERE id = $1', [e.id, d.status === 'escalated' ? 'escalated' : 'removed']);
    }
    await ctx.files.remove(raw);
    return 'done';
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

let busy = false;
/** Every minute: recordings that are finished are fetched and checked, and old ones go. */
export async function sweepRecordings(ctx: AppContext): Promise<{ checked: number; gone: number }> {
  // A long recording takes longer than a minute to check: never two rounds at once.
  if (busy) return { checked: 0, gone: 0 };
  busy = true;
  try {
    const now = ctx.now();
    const scanner = ctx.providers.imageScan ?? new TestImageScanner();
    let checked = 0;
    const later = (e: Rec) => ctx.db.query("UPDATE yuh_events SET recording_tries = recording_tries + 1, recording_status = CASE WHEN recording_tries + 1 >= $2 THEN 'failed' ELSE recording_status END WHERE id = $1", [e.id, R.attempts]);
    // Never started (the recorder couldn't be reached) and the event is over: the host is told so.
    await ctx.db.query("UPDATE yuh_events SET recording_status = 'failed' WHERE record AND started_at IS NOT NULL AND recording_status IS NULL AND starts_at + make_interval(mins => minutes + $2::int) < $1", [now.toISOString(), E.graceMinutesAfter]);
    for (const e of await ctx.db.query<Rec>(`SELECT ${REC} FROM yuh_events WHERE recording_status = 'recording' AND (ended_at IS NOT NULL OR cancelled_at IS NOT NULL OR starts_at < $1) ORDER BY starts_at LIMIT 50`, [now.toISOString()])) {
      const over = e.ended_at || e.cancelled_at || now > endsBy({ startsAt: new Date(e.starts_at), minutes: e.minutes });
      if (!over) continue;
      const room = `event-${e.id}`;
      const info = (await recorder<{ items?: Info[] }>(ctx, 'ListEgress', room, { egress_id: e.recording_ref }))?.items?.[0];
      const file = (info?.file_results ?? info?.fileResults)?.[0]?.filename;
      const status = String(info?.status ?? '');
      if (file && ['EGRESS_COMPLETE', 'EGRESS_LIMIT_REACHED'].includes(status)) await ctx.db.query("UPDATE yuh_events SET recording_status = 'checking', recording_key = $2, recording_tries = 0 WHERE id = $1", [e.id, file]);
      else if (['EGRESS_FAILED', 'EGRESS_ABORTED'].includes(status)) await ctx.db.query("UPDATE yuh_events SET recording_status = 'failed' WHERE id = $1", [e.id]);
      else {
        // Nobody ended the event, so nobody stopped the recorder either.
        if (!e.ended_at && !e.cancelled_at) await recorder(ctx, 'StopEgress', room, { egress_id: e.recording_ref });
        await later(e);
      }
    }
    for (const e of await ctx.db.query<Rec>(`SELECT ${REC} FROM yuh_events WHERE recording_status = 'checking' ORDER BY starts_at LIMIT 3`)) {
      if ((await check(ctx, e, scanner).catch(() => 'later' as const)) === 'later') await later(e);
      else checked += 1;
    }
    const old = await ctx.db.query<{ id: string }>("SELECT id FROM yuh_events WHERE recording_status = 'ready' AND recording_until < $1 LIMIT 100", [now.toISOString()]);
    for (const e of old) await dropRecording(ctx, e.id);
    return { checked, gone: old.length };
  } finally {
    busy = false;
  }
}

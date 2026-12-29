/**
 * Going live on the platforms that have an official way for it (registers/live-elsewhere.v1.json accounts): YouTube
 * (Live Streaming API) and Facebook Pages (Live Video API). Each start gives the address the picture is sent to and
 * the page where people see it. Read from their documentation on 2026-12-29.
 */
import { liveElsewhere, type LiveAccount } from '@yuhshi/registers/live-elsewhere';
import { accountRule, bearer, FORM, form, JSON_, obj, PlatformError, read, str, type Http, type Tokens } from './accounts';

const YT = 'https://www.googleapis.com/youtube/v3';
export type Started = { url: string; remoteId: string; link: string | null };

/** Whether a connection already lets YuhShi go live there. Only Google says what was allowed; Facebook's posting permission is enough. */
export function liveAllowed(a: LiveAccount, t: Tokens): boolean {
  const need = (liveElsewhere.accounts as Record<string, { scopes?: string[] }>)[a]?.scopes ?? [];
  const has = new Set((t.scope ?? '').split(/\s+/));
  return need.every((s) => has.has(s));
}

const plain = (e: unknown): never => {
  if (e instanceof PlatformError && /not enabled for live|liveStreamingNotEnabled/i.test(e.message))
    throw new PlatformError('youtube-off');
  throw e;
};

export async function startLive(a: LiveAccount, http: Http, t: Tokens, title: string, now: Date): Promise<Started> {
  if (a === 'facebook') {
    if (!t.pageId || !t.pageToken) throw new PlatformError('Connect Facebook again to go live there.', true);
    const g = accountRule('facebook').graph;
    const b = await read(await http(`${g}/${t.pageId}/live_videos`, { method: 'POST', headers: FORM, body: form({ status: 'LIVE_NOW', title, access_token: t.pageToken }) }));
    const url = str(b.secure_stream_url) || str(b.stream_url);
    if (!url || !b.id) throw new PlatformError('Facebook gave no place to send the live to.');
    let link: string | null = null;
    try {
      const seen = await read(await http(`${g}/${str(b.id)}?${form({ fields: 'permalink_url', access_token: t.pageToken })}`));
      link = str(seen.permalink_url) ? new URL(str(seen.permalink_url), 'https://www.facebook.com').toString() : null;
    } catch {
      // The live is on; only its address is missing.
    }
    return { url, remoteId: str(b.id), link };
  }
  const post = async (path: string, body?: unknown) => read(await http(`${YT}/${path}`, { method: 'POST', headers: { ...bearer(t.access), ...JSON_ }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  try {
    const cast = await post('liveBroadcasts?part=snippet,status,contentDetails', {
      snippet: { title, scheduledStartTime: now.toISOString() },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: true, enableAutoStop: true, monitorStream: { enableMonitorStream: false } },
    });
    const id = str(cast.id);
    const stream = await post('liveStreams?part=snippet,cdn,contentDetails', { snippet: { title }, cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' }, contentDetails: { isReusable: false } });
    const at = obj(obj(stream.cdn).ingestionInfo);
    const server = str(at.rtmpsIngestionAddress) || str(at.ingestionAddress);
    const key = str(at.streamName);
    if (!id || !server || !key) throw new PlatformError('YouTube gave no place to send the live to.');
    await post(`liveBroadcasts/bind?${form({ id, part: 'id', streamId: str(stream.id) })}`);
    return { url: `${server}/${key}`, remoteId: id, link: `https://www.youtube.com/watch?v=${id}` };
  } catch (e) {
    return plain(e);
  }
}

/** Ends the live there at once. The platform also ends it by itself when the picture stops. */
export async function endLive(a: LiveAccount, http: Http, t: Tokens, remoteId: string): Promise<void> {
  if (a === 'facebook') await read(await http(`${accountRule('facebook').graph}/${remoteId}`, { method: 'POST', headers: FORM, body: form({ end_live_video: 'true', access_token: t.pageToken ?? t.access }) }));
  else await read(await http(`${YT}/liveBroadcasts/transition?${form({ broadcastStatus: 'complete', id: remoteId, part: 'status' })}`, { method: 'POST', headers: bearer(t.access) }));
}

/**
 * Hands a request on as it came, and the answer back as it comes: nothing is held whole, so a long video passes through.
 * To the API over HTTP/2 when it is on another machine: Google Cloud Run takes at most 32 MiB in one HTTP/1 request.
 */
import { request, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import { connect, type ClientHttp2Session } from 'node:http2';

/** Node gives an HTTP/2 request the same shape (its compatibility API), so one set of words serves both. */
export type Req = IncomingMessage;
export type Res = ServerResponse;
/** Headers about one connection only; they mean nothing on the next one (RFC 9110, 7.6.1). */
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'http2-settings', 'host']);
const plain = (h: Record<string, string | string[] | undefined>): OutgoingHttpHeaders => Object.fromEntries(Object.entries(h).filter(([k, v]) => v !== undefined && !k.startsWith(':') && !HOP.has(k))) as OutgoingHttpHeaders;
export const hostOf = (req: Req): string => String(req.headers[':authority'] ?? req.headers.host ?? '');

function away(res: Res): void {
  if (res.headersSent) return void res.destroy();
  res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ ok: false, code: 'unavailable', message: 'YuhShi can’t be reached right now. Try again in a moment.' }));
}

const sessions = new Map<string, ClientHttp2Session>();
function session(origin: string): ClientHttp2Session {
  const kept = sessions.get(origin);
  if (kept && !kept.closed && !kept.destroyed) return kept;
  const s = connect(origin);
  const drop = () => sessions.get(origin) === s && sessions.delete(origin);
  s.on('error', drop);
  s.on('close', drop);
  s.on('goaway', drop);
  s.setTimeout(5 * 60_000, () => s.close());
  sessions.set(origin, s);
  return s;
}

/** `extra`: headers this address adds to every answer. */
export function forward(req: Req, res: Res, origin: string, extra: OutgoingHttpHeaders = {}): void {
  const headers = { ...plain(req.headers), 'x-forwarded-host': hostOf(req), 'x-forwarded-proto': 'https' };
  if (origin.startsWith('https:')) {
    const up = session(origin).request({ ...headers, ':method': req.method ?? 'GET', ':path': req.url ?? '/', ':scheme': 'https', ':authority': new URL(origin).host });
    up.on('response', (h) => {
      res.writeHead(Number(h[':status'] ?? 502), { ...plain(h as Record<string, string | string[]>), ...extra });
      up.pipe(res);
    });
    up.on('error', () => away(res));
    res.on('close', () => up.close());
    req.pipe(up);
    return;
  }
  const up = request(new URL(req.url ?? '/', origin), { method: req.method, headers: { ...headers, host: hostOf(req) } }, (r) => {
    res.writeHead(r.statusCode ?? 502, { ...plain(r.headers), ...extra });
    r.pipe(res);
  });
  up.on('error', () => away(res));
  res.on('close', () => up.destroy());
  req.pipe(up);
}

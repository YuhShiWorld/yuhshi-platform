/** The app's own files: hashed ones kept for a year, everything else asked for again; an address without a file is the app. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { OutgoingHttpHeaders } from 'node:http';
import type { Req, Res } from './forward';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };
const whole = async (p: string) => stat(p).then((s) => (s.isFile() ? s.size : null)).catch(() => null);

export async function sendFile(req: Req, res: Res, root: string, extra: OutgoingHttpHeaders): Promise<void> {
  const none = (status: number) => {
    res.writeHead(status, { ...extra, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(status === 405 ? 'Not allowed' : 'Not found');
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') return none(405);
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    return none(400);
  }
  if (path.includes('\0')) return none(400);
  let file = normalize(join(root, path));
  if (file !== root && !file.startsWith(root + sep)) return none(404);
  let size = await whole(file);
  if (size === null) {
    // A missing picture or script says so; an address inside the app opens the app.
    if (extname(path) && !path.includes('@')) return none(404);
    file = join(root, 'index.html');
    size = await whole(file);
    if (size === null) return none(404);
  }
  const ext = extname(file);
  const hashed = /[.-][0-9a-f]{16,}\.\w+$/.test(file);
  const headers: OutgoingHttpHeaders = { ...extra, 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache', 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end) {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` });
      return void res.end();
    }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) });
    return void (req.method === 'HEAD' ? res.end() : createReadStream(file, { start, end }).pipe(res));
  }
  // Made smaller once, when the image was built (scripts/squeeze.ts).
  const takes = String(req.headers['accept-encoding'] ?? '');
  for (const [name, end] of [['br', '.br'], ['gzip', '.gz']] as const) {
    if (!takes.includes(name)) continue;
    const small = await whole(file + end);
    if (small === null) continue;
    Object.assign(headers, { 'content-encoding': name, vary: 'accept-encoding' });
    file += end;
    size = small;
    break;
  }
  res.writeHead(200, { ...headers, 'content-length': String(size) });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(file).pipe(res);
}

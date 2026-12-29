/**
 * Long videos (YuhSagas up to 2 GB, NEW UPDATE owner 2026-12-18) are never held whole in memory: they are kept from a
 * file on disk, read back a piece at a time and served by range. Stores that can't do this fall back to put and get,
 * which is fine for the short videos that use them in tests.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FileStore } from '@yuhshi/providers';

/** How much is read from storage at a time when serving or copying a long video. */
export const STEP_BYTES = 8 * 1024 * 1024;

/** Keeps a file from disk: streamed where the store can, otherwise read once. */
export async function putPath(store: FileStore, key: string, path: string, contentType: string): Promise<void> {
  const { size } = await stat(path);
  if (store.putStream) return store.putStream(key, Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>, size, contentType);
  return store.put(key, new Uint8Array(await readFile(path)), contentType);
}

export async function sizeOf(store: FileStore, key: string): Promise<number | null> {
  if (store.size) return store.size(key);
  return (await store.get(key))?.bytes.length ?? null;
}

/** Bytes start to end (both included); null when the file is gone. */
export async function rangeOf(store: FileStore, key: string, start: number, end: number): Promise<Uint8Array | null> {
  if (store.getRange) return store.getRange(key, start, end);
  const f = await store.get(key);
  return f ? f.bytes.subarray(start, end + 1) : null;
}

/** Writes a stored file to disk a step at a time; false when it is gone. */
export async function saveTo(store: FileStore, key: string, path: string): Promise<boolean> {
  const total = store.size && store.getRange ? await store.size(key) : null;
  if (total === null) {
    const f = await store.get(key);
    if (!f) return false;
    await writeFile(path, f.bytes, { mode: 0o600 });
    return true;
  }
  const out = createWriteStream(path, { mode: 0o600 });
  try {
    for (let at = 0; at < total; at += STEP_BYTES) {
      const part = await store.getRange!(key, at, Math.min(total, at + STEP_BYTES) - 1);
      if (!part) return false;
      if (!out.write(part)) await new Promise((r) => out.once('drain', r));
    }
  } finally {
    out.end();
    await finished(out).catch(() => undefined);
  }
  return true;
}

/** Copies a stored file to another key without holding it whole (evidence kept as the law requires). */
export async function copyKey(store: FileStore, from: string, to: string, path: string, contentType: string): Promise<boolean> {
  if (!(await saveTo(store, from, path))) return false;
  await putPath(store, to, path, contentType);
  return true;
}

/**
 * Serves a stored video with byte ranges, reading only the asked-for part from storage. Players ask for ranges;
 * a request without one gets the whole file, streamed a step at a time.
 */
export async function serveStored(req: FastifyRequest, reply: FastifyReply, store: FileStore, key: string, contentType: string, keptSeconds = 0): Promise<FastifyReply | null> {
  const total = await sizeOf(store, key);
  if (total === null) return null;
  reply.header('content-type', contentType).header('cache-control', keptSeconds ? `private, max-age=${keptSeconds}` : 'private, no-store').header('x-robots-tag', 'noindex').header('accept-ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    // An open range is answered a step at a time; the player asks again for the rest.
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : Math.min(total - 1, start + STEP_BYTES - 1);
    if (start >= total || start > end) return reply.status(416).header('content-range', `bytes */${total}`).send();
    const bytes = await rangeOf(store, key, start, end);
    if (!bytes) return null;
    return reply.status(206).header('content-range', `bytes ${start}-${end}/${total}`).send(Buffer.from(bytes));
  }
  async function* steps() {
    for (let at = 0; at < total!; at += STEP_BYTES) {
      const part = await rangeOf(store, key, at, Math.min(total!, at + STEP_BYTES) - 1);
      if (!part) return;
      yield Buffer.from(part);
    }
  }
  return reply.header('content-length', String(total)).send(Readable.from(steps()));
}

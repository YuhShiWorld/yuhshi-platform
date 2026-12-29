/**
 * A long video sent in pieces (NEW UPDATE, owner 2026-12-18: YuhSagas up to 2 GB; registers/video.v1.json
 * posting.pieces). Each piece is tried again on its own, a break in the connection costs one piece, and after one the
 * server says which pieces it already has, so only the rest are sent. YuhShi's server puts them together and checks
 * the whole video before anyone sees it.
 */
import { video } from '@yuhshi/registers/video';
import type { Api, ApiResult } from './api';

const PIECES = (video.posting as unknown as { pieces: { singleUpToBytes: number; pieceBytes: number; retries: number } }).pieces;

/** Whether this file goes in pieces (larger than one upload). */
export function sendsInPieces(bytes: number): boolean {
  return bytes > PIECES.singleUpToBytes;
}

/** How many pieces a file of this size makes. */
export function pieceCount(bytes: number): number {
  return Math.max(1, Math.ceil(bytes / PIECES.pieceBytes));
}

function newSet(): string {
  const r = Array.from({ length: 4 }, () => Math.floor(Math.random() * 0xffffffff).toString(36)).join('');
  return `set-${Date.now().toString(36)}-${r}`.slice(0, 64);
}

export function sendInPieces<T>(api: Api, format: string, file: Blob, onProgress?: (done: number, total: number) => void): Promise<ApiResult<T>> {
  return sendPieces<T>(api, file, {
    piece: (set, n) => `/v1/videos/uploads/pieces?format=${encodeURIComponent(format)}&set=${set}&n=${n}&total=${file.size}`,
    finish: (set, count) => api.post<T>('/v1/videos/uploads/finish', { format, set, count }),
  }, onProgress);
}

/** Any big file in pieces: where each goes, and what puts them together. */
export async function sendPieces<T>(api: Api, file: Blob, to: { piece: (set: string, n: number) => string; finish: (set: string, count: number) => Promise<ApiResult<T>> }, onProgress?: (done: number, total: number) => void): Promise<ApiResult<T>> {
  const total = pieceCount(file.size);
  const set = newSet();
  const sendOne = async (n: number): Promise<ApiResult<{ n: number }>> => {
    const part = file.slice(n * PIECES.pieceBytes, Math.min(file.size, (n + 1) * PIECES.pieceBytes));
    let last: ApiResult<{ n: number }> | null = null;
    for (let attempt = 0; attempt <= PIECES.retries; attempt++) {
      last = await api.upload<{ n: number }>(to.piece(set, n), part, 'application/x-yuhshi-piece');
      // Refused (too large, not allowed) is final; offline and server trouble are tried again.
      if (last.ok || last.kind === 'refused' || last.kind === 'signed-out') return last;
    }
    return last!;
  };
  const sendMissing = async (have: ReadonlySet<number>): Promise<ApiResult<{ n: number }> | null> => {
    let done = have.size;
    onProgress?.(done, total);
    for (let n = 0; n < total; n++) {
      if (have.has(n)) continue;
      const r = await sendOne(n);
      if (!r.ok) return r;
      onProgress?.(++done, total);
    }
    return null;
  };
  const failed = await sendMissing(new Set());
  if (failed && !failed.ok) return failed as ApiResult<T>;
  let finish = await to.finish(set, total);
  // Some pieces did not arrive: ask which, send the rest, then finish once more.
  if (!finish.ok && finish.field === 'pieces') {
    const have = await api.get<{ have: number[] }>(`/v1/videos/uploads/pieces?set=${set}`);
    if (!have.ok) return have as ApiResult<T>;
    const again = await sendMissing(new Set(have.data.have));
    if (again && !again.ok) return again as ApiResult<T>;
    finish = await to.finish(set, total);
  }
  return finish;
}

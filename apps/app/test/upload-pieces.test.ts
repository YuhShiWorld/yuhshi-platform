/** A long video sent in pieces (NEW UPDATE, owner 2026-12-18: YuhSagas up to 2 GB). */
import { describe, expect, it } from 'vitest';
import type { Api, ApiResult } from '../src/api';
import { pieceCount, sendInPieces, sendsInPieces } from '../src/upload-pieces';

const MB = 1024 * 1024;

function fakeApi(opts: { dropOnce?: number[]; refuse?: boolean } = {}) {
  const have = new Set<number>();
  const dropped = new Set<number>();
  const calls: string[] = [];
  const api: Api = {
    async get<T>(path: string) {
      calls.push(`GET ${path.split('?')[0]}`);
      return { ok: true, status: 200, data: { have: [...have].sort((a, b) => a - b) } as T };
    },
    async post<T>(path: string, body?: unknown) {
      calls.push(`POST ${path}`);
      const count = (body as { count: number }).count;
      const all = Array.from({ length: count }, (_, i) => i).every((i) => have.has(i));
      return all ? { ok: true, status: 201, data: { id: 'file_1' } as T } : ({ ok: false, status: 400, kind: 'refused', message: 'missing', field: 'pieces' } as ApiResult<T>);
    },
    async put<T>() {
      return { ok: true, status: 200, data: {} as T };
    },
    async del<T>() {
      return { ok: true, status: 200, data: {} as T };
    },
    async upload<T>(path: string, file: Blob) {
      const n = Number(new URL(`https://x${path}`).searchParams.get('n'));
      calls.push(`PIECE ${n} ${file.size}`);
      if (opts.refuse) return { ok: false, status: 400, kind: 'refused', message: 'too large' } as ApiResult<T>;
      // A piece the network loses once: it "arrives" as sent but the server never keeps it.
      if (opts.dropOnce?.includes(n) && !dropped.has(n)) {
        dropped.add(n);
        return { ok: true, status: 201, data: { n } as T };
      }
      have.add(n);
      return { ok: true, status: 201, data: { n } as T };
    },
  };
  return { api, calls, have };
}

describe('long videos in pieces', () => {
  it('sends only big files in pieces of 16 MB', () => {
    expect(sendsInPieces(10 * MB)).toBe(false);
    expect(sendsInPieces(65 * MB)).toBe(true);
    expect(pieceCount(65 * MB)).toBe(5);
  });

  it('sends every piece, then finishes, saying how far it has gone', async () => {
    const { api, calls } = fakeApi();
    const seen: string[] = [];
    const r = await sendInPieces<{ id: string }>(api, 'sagas', new Blob([new Uint8Array(40 * MB)]), (d, t) => seen.push(`${d}/${t}`));
    expect(r).toMatchObject({ ok: true, data: { id: 'file_1' } });
    expect(calls.filter((c) => c.startsWith('PIECE')).map((c) => c.split(' ')[2])).toEqual([String(16 * MB), String(16 * MB), String(8 * MB)]);
    expect(seen).toEqual(['0/3', '1/3', '2/3', '3/3']);
  });

  it('asks which pieces arrived and sends only the missing ones before finishing again', async () => {
    const { api, calls } = fakeApi({ dropOnce: [1] });
    const r = await sendInPieces<{ id: string }>(api, 'sagas', new Blob([new Uint8Array(40 * MB)]));
    expect(r.ok).toBe(true);
    expect(calls).toEqual(['PIECE 0 16777216', 'PIECE 1 16777216', 'PIECE 2 8388608', 'POST /v1/videos/uploads/finish', 'GET /v1/videos/uploads/pieces', 'PIECE 1 16777216', 'POST /v1/videos/uploads/finish']);
  });

  it('stops at a refusal and gives its words back', async () => {
    const { api } = fakeApi({ refuse: true });
    const r = await sendInPieces(api, 'sagas', new Blob([new Uint8Array(20 * MB)]));
    expect(r).toMatchObject({ ok: false, kind: 'refused', message: 'too large' });
  });
});

/**
 * Calls to the YuhShi API. The web sends the sign-in cookie (same origin) with "Yuhshi-Request: 1";
 * phones send their session as a Bearer token. Every failure becomes plain words, never a code.
 */
import { saidLimited } from './account-status';
import { saidClosed } from './maintenance';

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; kind: 'offline' | 'signed-out' | 'refused' | 'server'; message: string | null; code?: string; field?: string };

export interface Api {
  get<T>(path: string): Promise<ApiResult<T>>;
  post<T>(path: string, body?: unknown): Promise<ApiResult<T>>;
  put<T>(path: string, body?: unknown): Promise<ApiResult<T>>;
  del<T>(path: string): Promise<ApiResult<T>>;
  /** Sends a file as itself (a video turn), not as JSON. */
  upload<T>(path: string, file: Blob, type: string): Promise<ApiResult<T>>;
}

/** Hears which address something was just changed at, once the server said yes. */
const changed = new Set<(path: string) => void>();
export const onChanged = (f: (path: string) => void): (() => void) => {
  changed.add(f);
  return () => void changed.delete(f);
};

export function createApi(opts: { base: string; fetch: typeof fetch; token: () => string | null }): Api {
  async function call<T>(method: string, path: string, body?: unknown, file?: { blob: Blob; type: string }): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { accept: 'application/json', 'yuhshi-request': '1' };
    const token = opts.token();
    if (token) headers.authorization = `Bearer ${token}`;
    if (file) headers['content-type'] = file.type;
    else if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await opts.fetch(`${opts.base}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(file ? { body: file.blob } : body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return { ok: false, status: 0, kind: 'offline', message: null };
    }
    let data: Record<string, unknown> = {};
    // An answer that broke off on the way is no answer: never taken for an empty one (a weak connection, CI 2026-12-25).
    const words = await res.text().catch(() => null);
    if (words === null) return { ok: false, status: 0, kind: 'offline', message: null };
    try {
      if (words) data = JSON.parse(words) as Record<string, unknown>;
    } catch {
      // Not JSON: an edge or proxy page, never YuhShi's own answer. An error's status says the rest below.
      if (res.ok) return { ok: false, status: res.status, kind: 'server', message: null };
    }
    if (res.ok && method !== 'GET') changed.forEach((f) => f(path));
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    // Closed for maintenance: like no connection, what was written waits; the page says why (registers/maintenance.v1.json).
    if (res.status === 503 && data.code === 'maintenance') {
      saidClosed(data.maintenance);
      return { ok: false, status: 503, kind: 'offline', message: null, code: 'maintenance' };
    }
    const message = typeof data.message === 'string' ? data.message : null;
    const code = typeof data.code === 'string' ? data.code : undefined;
    const field = typeof data.field === 'string' ? data.field : undefined;
    // Off for this person after a violation: one window says until when and why (registers/violations.v1.json).
    if (field?.startsWith('limited:')) saidLimited(field);
    const kind = res.status === 401 ? 'signed-out' : res.status >= 500 || res.status === 0 ? 'server' : 'refused';
    return { ok: false, status: res.status, kind, message, ...(code ? { code } : {}), ...(field ? { field } : {}) };
  }
  return {
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body ?? {}),
    put: (path, body) => call('PUT', path, body ?? {}),
    del: (path) => call('DELETE', path),
    upload: (path, blob, type) => call('POST', path, undefined, { blob, type }),
  };
}

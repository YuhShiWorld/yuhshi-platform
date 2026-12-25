/**
 * Talks to the YuhShi API on the same address (app.yuhshi.com). The sign-in cookie travels by itself;
 * every request that changes something carries Yuhshi-Request: 1, which the API demands for cookie sessions.
 * Answers come back as plain words, never as raw errors, and never contain a key.
 */
export type ApiResult<T> = ({ ok: true } & T) | { ok: false; status: number; code: string; message: string };

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const OFFLINE = 'You are offline. Nothing was sent; try again when you are connected.';
const UNREACHABLE = 'YuhShi could not be reached. Nothing was changed; try again in a moment.';

export function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, fetcher: Fetcher = fetch): Promise<ApiResult<T>> {
  if (!isOnline()) return { ok: false, status: 0, code: 'offline', message: OFFLINE };
  const headers: Record<string, string> = { accept: 'application/json' };
  if (method !== 'GET') headers['yuhshi-request'] = '1';
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetcher(path, { method, headers, credentials: 'same-origin', cache: 'no-store', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  } catch {
    return { ok: false, status: 0, code: 'unreachable', message: UNREACHABLE };
  }
  let data: Record<string, unknown> = {};
  // An answer that broke off on the way is no answer: never taken for an empty one.
  const words = await res.text().catch(() => null);
  if (words === null) return { ok: false, status: 0, code: 'unreachable', message: 'The answer from YuhShi broke off. Look again before you repeat anything.' };
  try {
    if (words) data = JSON.parse(words) as Record<string, unknown>;
  } catch {
    // Not JSON is reported by its status below.
  }
  if (res.ok && data.ok !== false) return { ...(data as T), ok: true };
  return {
    ok: false,
    status: res.status,
    code: typeof data.code === 'string' ? data.code : 'error',
    message: typeof data.message === 'string' ? data.message : `Something went wrong (${res.status}). Nothing was changed; try again.`,
  };
}

/** What the screen should show for a failed first load. */
export type Gate = 'signed-out' | 'needs-passkey' | 'not-staff' | 'offline' | 'error';

export function gateFor(status: number, code: string): Gate {
  if (code === 'offline') return 'offline';
  if (status === 401) return 'signed-out';
  if (status === 403) return 'needs-passkey';
  if (status === 404) return 'not-staff';
  return 'error';
}

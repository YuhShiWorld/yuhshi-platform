/** A device and a Yuhshi API that live in memory, so the whole app can be driven in tests. */
import type { ConnectionMode } from '@yuhshi/contracts';
import { MemoryStore } from '@yuhshi/sync';
import type { Platform, PrefName } from '../src/platform';

export interface FakeDevice extends Platform {
  prefsMap: Map<string, string>;
  store: MemoryStore;
  pathNow: string;
  hash: Record<string, string>;
  query: Record<string, string>;
  opened: string[];
  setConnection(mode: ConnectionMode): void;
  langApplied: Array<{ lang: string; dir: string }>;
  title: string;
}

export function fakeDevice(api: FakeApi, init: { path?: string; prefs?: Record<string, string>; languages?: string[]; region?: string } = {}): FakeDevice {
  let mode: ConnectionMode = 'online';
  const listeners = new Set<() => void>();
  const pops = new Set<() => void>();
  const prefsMap = new Map(Object.entries(init.prefs ?? {}));
  const store = new MemoryStore();
  const d: FakeDevice = {
    kind: 'web',
    prefsMap,
    store,
    pathNow: init.path ?? '/',
    hash: {},
    query: {},
    opened: [],
    langApplied: [],
    title: '',
    prefs: {
      get: (n: PrefName) => prefsMap.get(n) ?? null,
      set: (n: PrefName, v: string) => void prefsMap.set(n, v),
      remove: (n: PrefName) => void prefsMap.delete(n),
    },
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    openStore: async () => store,
    apiBase: 'https://app.yuhshi.com',
    fetch: ((url: string, init?: RequestInit) => {
      if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
      return api.handle(url, init);
    }) as typeof fetch,
    preferredLanguages: () => init.languages ?? ['en-GB'],
    region: () => init.region ?? 'NG',
    lowMemory: () => false,
    meteredData: () => false,
    connection: () => mode,
    onConnectionChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    setConnection(m) {
      mode = m;
      for (const cb of listeners) cb();
    },
    deviceName: () => 'Test browser',
    applyLanguage(lang, dir) {
      d.langApplied.push({ lang, dir });
      return false;
    },
    restart: () => {},
    passkeysSupported: () => false,
    location: {
      path: () => d.pathNow,
      push: (p) => void (d.pathNow = p),
      replace: (p) => void (d.pathNow = p.split(/[?#]/)[0]!),
      onPop(cb) {
        pops.add(cb);
        return () => pops.delete(cb);
      },
      takeHash() {
        const h = d.hash;
        d.hash = {};
        return h;
      },
      takeQuery(name) {
        const v = d.query[name] ?? null;
        delete d.query[name];
        return v;
      },
      open: (url) => void d.opened.push(url),
    },
    noindex: () => {},
    setTitle: (t) => void (d.title = t),
  };
  return d;
}

export interface FakeApi {
  handle(url: string, init?: RequestInit): Promise<Response>;
  calls: Array<{ method: string; path: string; body: unknown }>;
  signedIn: boolean;
  user: { userId: string; username: string | null; displayName: string | null };
  ops: Array<{ opId: string; type: string }>;
  outsideProviders: string[];
}

export function fakeApi(): FakeApi {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const api: FakeApi = {
    calls: [],
    signedIn: false,
    user: { userId: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W', username: 'ama', displayName: 'Ama' },
    ops: [],
    outsideProviders: [],
    async handle(url, init) {
      const u = new URL(url);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      api.calls.push({ method, path: u.pathname + u.search, body });
      const p = u.pathname;
      if (p === '/v1/auth/outside') return json(200, { ok: true, providers: api.outsideProviders.map((id) => ({ id })) });
      if (p === '/v1/auth/email/start') return json(202, { ok: true });
      if (p === '/v1/auth/email/finish') {
        if (body.token !== 'good') return json(400, { ok: false, code: 'invalid', message: 'expired' });
        api.signedIn = true;
        return json(200, { ok: true, userId: api.user.userId, sessionToken: 't', sessionId: 'ses_1', isNew: false, next: null });
      }
      if (!api.signedIn) return json(401, { ok: false, code: 'unauthenticated', message: 'Please sign in to continue.' });
      if (p === '/v1/me') return json(200, { ok: true, ...api.user, namesSet: true, ageChecked: false });
      if (p === '/v1/me/lock-key') return json(200, { ok: true, key: Buffer.alloc(32, 9).toString('base64url') });
      if (p === '/v1/ops') {
        const ops = body.ops as Array<{ opId: string; type: string }>;
        api.ops.push(...ops);
        return json(200, { ok: true, results: ops.map((o) => ({ opId: o.opId, state: 'delivered' })) });
      }
      if (p === '/v1/auth/signout') {
        api.signedIn = false;
        return json(200, { ok: true });
      }
      if (p === '/v1/sessions') return json(200, { ok: true, sessions: [{ id: 'ses_1', deviceName: 'Test browser', method: 'email-link', signedInAt: '2026-12-01T10:00:00.000Z', current: true }, { id: 'ses_2', deviceName: 'Pixel 8', method: 'passkey', signedInAt: '2026-11-30T10:00:00.000Z', current: false }] });
      if (p === '/v1/me/outside') return json(200, { ok: true, connected: [] });
      if (p === '/v1/me/names' && method === 'GET') return json(200, { ok: true, realName: null, displayName: api.user.displayName });
      if (p === '/v1/me/names') {
        api.user.displayName = body.displayName;
        return json(200, { ok: true });
      }
      if (p === '/v1/usernames/check') {
        const name = u.searchParams.get('name');
        if (name === 'taken') return json(200, { ok: true, free: false, reason: 'taken', message: 'x', suggestions: ['taken_ng', 'taken.1', 'taken26'] });
        return json(200, { ok: true, free: true, username: name });
      }
      if (p === '/v1/usernames') {
        api.user.username = body.username;
        return json(200, { ok: true, username: body.username, changed: true });
      }
      if (p === '/v1/passkeys') return json(200, { ok: true, passkeys: [] });
      if (p === '/v1/blocks') return json(200, { ok: true, blocked: [{ userId: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0X', displayName: 'Kofi', username: 'kofi.b', blockedAt: '2026-11-30T10:00:00.000Z' }] });
      if (p === '/v1/reports') return json(200, { ok: true, reports: [{ id: 'rpt_1', reason: 'scam', subjectKind: 'person', status: 'decided', outcome: 'limit', createdAt: '2026-11-30T10:00:00.000Z', decidedAt: '2026-11-30T12:00:00.000Z', decisionId: 'dcs_1', appealUntil: '2099-01-01T00:00:00.000Z' }] });
      if (p === '/v1/me/decisions') return json(200, { ok: true, decisions: [{ id: 'dcs_2', outcome: 'reminder', words: '', rule: 'no-harassment', decidedAt: '2026-11-30T12:00:00.000Z', appealUntil: '2099-01-01T00:00:00.000Z' }], limit: null });
      if (p.startsWith('/v1/sessions/') && method === 'DELETE') return json(200, { ok: true });
      return json(404, { ok: false, code: 'notFound', message: 'Not found' });
    },
  };
  return api;
}

/** A device and a YuhShi API that live in memory, so the whole app can be driven in tests. */
import type { ConnectionMode } from '@yuhshi/contracts';
import { MemoryStore } from '@yuhshi/sync';
import type { Platform, PrefName } from '../src/platform';
import { now } from '@yuhshi/registers/now';

/**
 * Reaching a call waits for the matching poll, which runs once every `signalPollMs` (1 s), the same as Testing
 * Library's default wait; under a busy test run the poll can land just after it. Wait for up to three polls instead.
 */
const parted = (p: string): [string, string] => [p.split(/[?#]/)[0]!, /\?[^#]*/.exec(p)?.[0] ?? ''];
export const CALL_WAIT = { timeout: now.calls.signalPollMs * 3 };

export interface FakeDevice extends Platform {
  prefsMap: Map<string, string>;
  store: MemoryStore;
  pathNow: string;
  /** "?id=…" after the path. */
  searchNow: string;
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
    pathNow: parted(init.path ?? '/')[0],
    searchNow: parted(init.path ?? '/')[1],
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
    onWifi: () => null,
    meteredData: () => false,
    reducedData: () => false,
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
      search: () => d.searchNow,
      push: (p) => void ([d.pathNow, d.searchNow] = parted(p)),
      replace: (p) => void ([d.pathNow, d.searchNow] = parted(p)),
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
  /** Addresses that fail (the server is there, but answers with an error). */
  down?: RegExp | null;
  user: { userId: string; username: string | null; displayName: string | null };
  ageChecked: boolean;
  ops: Array<{ opId: string; type: string }>;
  /** Your own lists beyond Watch later and Favourites (Save to a list). */
  lists: Array<{ id: string; kind: 'own' | 'later' | 'favourites'; name: string | null; visibility: 'private' | 'public'; count: number; cover: string | null }>;
  outsideProviders: string[];
  newAccount: boolean;
  security: Record<string, unknown>;
  confirmed: boolean;
  frozen: boolean;
  /** The two-step check (2FA) is on for the account: sign-ins without the trusted-device note get a ticket. */
  twoStepOn: boolean;
  /** World's and Keep Ups' data: passport stamps, YuhShis, the people kept up with and how many keep up with you. */
  stamps: Array<{ country: string; kind: string; awardedAt: string }>;
  moments: unknown[];
  /** The notifications list (GET /v1/notifications). */
  notes: Record<string, unknown>[];
  /** @names that find someone you can't mention (POST /v1/me/mentions answers them as cannot). */
  cannotMention: string[];
  /** GIFs from the free partner (GET /v1/gifs); null when no partner key is in. */
  gifs: Array<Record<string, unknown>> | null;
  exchanges: unknown[];
  friends: Array<{ userId: string; displayName: string | null; username: string | null; country: string | null }>;
  meetPeople: Array<{ userId: string; displayName: string | null; username: string | null; country: string | null; languages: string[]; interests: string[]; intro: string | null }>;
  meetSettings: { visible: boolean; interests: string[]; intro: string };
  spotlight: boolean;
  keeping: Array<{ userId: string; displayName: string | null; username: string | null }>;
  withYou: number | null;
  /** YuhHop: open in the person's country (preview builds report it open). */
  nowOpen: boolean;
  /** Drops exist in the viewer's country (none until YuhDrop is built). */
  dropsAvailable: boolean;
  /** YuhHop: the next queue call finds someone. */
  nowMatch: boolean;
  /** YuhHop: gender-based matching switched on in this country. */
  nowGenderOpen: boolean;
  /** Report from a video: the usernames taking part in it (its creator and people with comments showing). */
  takingPart: string[];
  /** YuhGo: who you can call (people who keep up with you too). */
  goPeople: Array<{ userId: string; displayName: string | null; username: string | null; country: string | null; away?: boolean }>; /** Unavailable by the time a G-YuhGo rings. */ goneAway?: string[];
  /** YuhGo: the call the server returns for GET /v1/now/call (one coming in, or yours once answered). */
  callNow: Record<string, unknown> | null;
  /** A second YuhGo ringing while another call is on, and one of yours waiting to go on here. */
  ringing: Record<string, unknown> | null;
  moving: Record<string, unknown> | null;
  movingRoom: { roomId: string } | null;
  takenAs?: { camera: boolean; mic: boolean };
  /** YuhGo: how the last call ended, when there is none now. */
  lastCall: Record<string, unknown> | null;
  /** YuhGo: the server says ok but sends no call (a broken answer the app must survive). */
  goNoCall: boolean;
  /** G-YuhGo: the room the app sees, a group call ringing for you, and what the app asked the room to do. */
  room: Record<string, unknown> | null;
  roomInvite: Record<string, unknown> | null;
  roomActions: { action: string; body: unknown }[];
  /** Build session M4 (YuhLearn, YuhExplore): what the pretend server says to its own addresses, as [status, data]. */
  m4: (method: string, path: string, body: unknown) => [number, Record<string, unknown>] | null;
  /** Build session M2 (YuhDrop): what the pretend server says to /v1/drops…, as [status, data]; null leaves it to the rest. */
  m2: (method: string, path: string, body: unknown) => [number, Record<string, unknown>] | null;
  /** YuhEvents: the events the app sees, the room, and what the app asked. */
  events: Record<string, unknown>[];
  eventRoom: Record<string, unknown> | null;
  eventActions: { path: string; method: string; body: unknown }[];
  /** YuhSpace: the spaces the app sees, what is in each, and what the app asked. */
  spaces: Record<string, unknown>[];
  spaceStuff: Record<string, { posts: Record<string, unknown>[]; discussions: Record<string, unknown>[]; replies: Record<string, Record<string, unknown>[]>; library: Record<string, unknown>[]; members: Record<string, unknown>[]; events: Record<string, unknown>[]; requests: Record<string, unknown>[]; reported: Record<string, unknown>[]; messages: Record<string, unknown>[] }>;
  spaceActions: { path: string; method: string; body: unknown }[];
  /** YuhKin: groups the app sees, posts per group, proposals, and what the app asked. */
  kinGroups: Record<string, unknown>[];
  /** YuhWallet: what /v1/me/points answers. */
  wallet: Record<string, unknown>;
  /** Send YuhGift with YuhPoints: what the offer says and every gift sent. */
  gifts: { balance: number; pointsOpen: boolean; needsConfirmFrom: number | null; sent: Record<string, unknown>[]; offerHold?: Promise<void> | null };
  giftChoice: string[];
  cashOuts: Record<string, unknown>[];
  kinPosts: Record<string, Record<string, unknown>[]>;
  kinReplies: Record<string, Record<string, unknown>[]>;
  kinNews: Record<string, unknown>[];
  kinMine: Record<string, unknown>[];
  kinActions: { path: string; method: string; body: unknown }[];
  spaceLive: Record<string, { channels: Record<string, unknown>[]; messages: Record<string, Record<string, unknown>[]>; rooms: Record<string, unknown>[] }>;
}

export function fakeApi(): FakeApi {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const api: FakeApi = {
    calls: [],
    signedIn: false,
    user: { userId: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W', username: 'ama', displayName: 'Ama' },
    ageChecked: false,
    ops: [],
    lists: [],
    outsideProviders: [],
    newAccount: false,
    confirmed: false,
    twoStepOn: false,
    stamps: [],
    moments: [],
    notes: [],
    cannotMention: ['lin.wei'],
    gifs: null,
    exchanges: [],
    friends: [],
    meetPeople: [],
    meetSettings: { visible: false, interests: [], intro: '' },
    spotlight: false,
    keeping: [],
    withYou: null,
    nowOpen: true,
    dropsAvailable: false,
    nowMatch: false,
    nowGenderOpen: false,
    goPeople: [],
    callNow: null,
    ringing: null,
    moving: null,
    movingRoom: null,
    lastCall: null,
    goNoCall: false,
    room: null,
    roomInvite: null,
    roomActions: [],
    // Nobody has dropped anything yet: the Drops side and the asks are empty.
    m2: (m, p) => (m === 'GET' && (p === '/v1/drops' || p === '/v1/drops/asks') ? [200, { drops: [] }] : null),
    m4: (_m, p) => (p.split('?')[0] === '/v1/learn/lessons' ? [200, { lessons: [] }] : p.split('?')[0] === '/v1/learn/courses' ? [200, { courses: [] }] : null),
    events: [],
    eventRoom: null,
    eventActions: [],
    spaces: [],
    spaceStuff: {},
    spaceActions: [],
    spaceLive: {},
    kinGroups: ['languages', 'music', 'food', 'education', 'technology', 'arts', 'culture', 'sports', 'hobbies', 'learning', 'collaboration'].map((i) => ({ id: `kin_${i}`, interest: i, core: true, name: null, about: null, joined: false })),
    kinPosts: {},
    kinReplies: {},
    kinNews: [],
    gifts: { balance: 2300, pointsOpen: true, needsConfirmFrom: null, sent: [] },
    giftChoice: [],
    cashOuts: [],
    wallet: { plan: 'free', giftChoice: 'points', cashOut: { minimumPoints: null, pointsPer10Usd: null, open: false, thisMonth: null }, canEarn: true, spending: 360, cashable: 0, pointsPerUsd: 1000, week: { days: 2, needed: 3, earned: false }, schedule: [{ id: 'daily-visit', points: 10, per: 'day' }, { id: 'age-check', points: 200, per: 'once', done: true }, { id: 'yuhgo-10-minutes', points: 20, per: '10 minutes', dayMax: 200, today: 40 }, { id: 'report-confirmed', points: 50, per: 'report', monthMax: 5 }], history: [{ id: 'pts_1', amount: 200, source: 'earned', rule: 'age-check', at: '2026-12-16T09:00:00.000Z', cashable: false }, { id: 'pts_2', amount: 10, source: 'earned', rule: 'daily-visit', at: '2026-12-16T09:00:00.000Z', cashable: false }] },
    kinMine: [],
    kinActions: [],
    frozen: false,
    takingPart: [],
    security: {
      email: { masked: 'a***@e***.com' },
      phone: null,
      password: { set: false, setAt: null },
      passkeys: 0,
      twoStep: { app: false, keys: 0 },
      recoveryCodes: { set: true, backupLeft: 10 },
      passportFriends: 0,
      restrictedUntil: null,
      signupComplete: true,
      moneyReady: false,
      missing: ['phone'],
      reminder: { card: false, notify: false },
      fixes: ['add-phone', 'add-passkey', 'choose-passport-friends'],
      recentSignIns: [{ id: 'ses_1', deviceName: 'Test browser', method: 'email-code', at: '2026-12-01T10:00:00.000Z', active: true, current: true }],
    },
    async handle(url, init) {
      const u = new URL(url);
      const method = init?.method ?? 'GET';
      // A file (an upload) is passed on as it is; everything else is JSON.
      const body = init?.body ? (typeof init.body === 'string' ? JSON.parse(init.body) : init.body) : undefined;
      api.calls.push({ method, path: u.pathname + u.search, body });
      const p = u.pathname;
      if (api.down?.test(p)) return json(500, { ok: false, error: { code: 'server', message: null } });
      if (method === 'GET' && p === '/v1/me/phrases') return json(200, { ok: true, phrases: [] });
      if (method === 'GET' && p === '/v1/pub/live') return json(200, { ok: true, live: [] });
      if (p === '/v1/recover/code') {
        if (body.code !== 'ABCD-EFGH') return json(400, { ok: false, code: 'invalid', field: 'code', message: "That code didn't work." });
        api.signedIn = true;
        return json(200, { ok: true, userId: api.user.userId, sessionToken: 't', sessionId: 'ses_9', isNew: false, next: null, signupComplete: true });
      }
      if (p === '/v1/auth/outside') return json(200, { ok: true, providers: api.outsideProviders.map((id) => ({ id })) });
      if (p === '/v1/auth/email/start') return json(202, { ok: true, codeId: 'cod_1', channel: 'email' });
      if (p === '/v1/auth/code/start') {
        if (body.channel === 'phone' && String(body.to).replace(/\D/g, '').length < 8) return json(400, { ok: false, code: 'invalid', field: 'to', message: 'Enter your phone number with its country code.' });
        return json(202, { ok: true, codeId: 'cod_1', last2: body.channel === 'phone' ? String(body.to).slice(-2) : null });
      }
      if (p === '/v1/auth/code/finish') {
        if (body.code !== '123456') return json(400, { ok: false, code: 'invalid', field: 'code', message: "That code isn't right. Check it and try again." });
        if (api.twoStepOn && body.trust !== 'trusted-1') return json(200, { ok: true, twoStep: { ticket: 'tsk_1', app: true, keys: false } });
        api.signedIn = true;
        return json(200, { ok: true, userId: api.user.userId, sessionToken: 't', sessionId: 'ses_1', isNew: api.newAccount, next: null, signupComplete: !api.newAccount });
      }
      if (p === '/v1/auth/two-step') {
        if (body.ticket !== 'tsk_1') return json(422, { ok: false, code: 'invalid', message: 'This sign-in has expired. Start again.' });
        if (body.code !== '654321') return json(401, { ok: false, code: 'unauthenticated', field: 'code', message: "That code didn't work." });
        api.signedIn = true;
        return json(200, { ok: true, userId: api.user.userId, sessionToken: 't', sessionId: 'ses_1', isNew: false, next: null, signupComplete: true, trust: 'trusted-1' });
      }
      if (p === '/v1/auth/email/finish') {
        if (body.token !== 'good') return json(400, { ok: false, code: 'invalid', message: 'expired' });
        api.signedIn = true;
        return json(200, { ok: true, userId: api.user.userId, sessionToken: 't', sessionId: 'ses_1', isNew: false, next: null });
      }
      if (!api.signedIn) return json(401, { ok: false, code: 'unauthenticated', message: 'Please sign in to continue.' });
      if (p === '/v1/me') return json(200, { ok: true, ...api.user, namesSet: true, ageChecked: api.ageChecked, signupComplete: !api.newAccount });
      if (p === '/v1/me/security/contacts') return api.confirmed ? json(200, { ok: true, email: 'ama.mensah@example.com', phone: '+233201234547' }) : json(403, { ok: false, code: 'confirmNeeded', message: "Confirm it's you to make this change." });
      if (p === '/v1/me/security') return json(200, { ok: true, ...api.security });
      if (p === '/v1/me/security/reminder') return json(200, { ok: true });
      if (p === '/v1/me/approvals') return json(200, { ok: true, approvals: [] });
      if (p === '/v1/me/recovery' && method === 'GET') return json(200, { ok: true, requests: [] });
      if (p === '/v1/me/recovery-asks') return json(200, { ok: true, asks: [] });
      if (p === '/v1/auth/confirm/password') {
        if (body.password !== 'correct horse battery staple') return json(401, { ok: false, code: 'unauthenticated', message: "That password didn't match." });
        api.confirmed = true;
        return json(200, { ok: true });
      }
      if (p === '/v1/auth/confirm/two-step') {
        if (body.code !== '654321') return json(401, { ok: false, code: 'unauthenticated', field: 'code', message: "That code didn't work." });
        api.confirmed = true;
        return json(200, { ok: true });
      }
      if (p === '/v1/me/two-step' && method === 'GET') {
        const t = api.security.twoStep as { app: boolean; keys: number };
        return json(200, { ok: true, app: { on: t.app, since: t.app ? '2026-12-03T10:00:00.000Z' : null }, keys: [], backupCodesLeft: 10 });
      }
      if (p === '/v1/me/two-step/app/start') {
        if (!api.confirmed) return json(403, { ok: false, code: 'confirmNeeded', message: "Confirm it's you first." });
        return json(200, { ok: true, secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', uri: 'otpauth://totp/YuhShi:%40ama?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=YuhShi' });
      }
      if (p === '/v1/me/two-step/app/finish') {
        if (body.code !== '654321') return json(400, { ok: false, code: 'invalid', field: 'code', message: "That code didn't work." });
        api.security = { ...api.security, twoStep: { app: true, keys: 0 }, fixes: (api.security.fixes as string[]).filter((f) => f !== 'add-two-step') };
        return json(200, { ok: true });
      }
      if (p.startsWith('/v1/me/approvals/')) {
        if (!api.confirmed && body.decision !== 'decline') return json(403, { ok: false, code: 'confirmNeeded', message: "Confirm it's you first." });
        return json(200, { ok: true });
      }
      if (p === '/v1/me/freeze') {
        api.frozen = true;
        api.signedIn = false;
        return json(200, { ok: true });
      }
      if (p === '/v1/me/signup/birth-date') return json(200, { ok: true, adult: true });
      if (p === '/v1/me/contacts/later') return json(200, { ok: true });
      if (p === '/v1/me/password' && method === 'PUT') return json(200, { ok: true });
      if (p === '/v1/me/recovery-codes') return json(200, { ok: true, recoveryCode: 'KQ7MP-4XN2R-H8WTB-3CVJD', backupCodes: ['7KQM-4XNR', 'H8WT-B3CV'] });
      if (p === '/v1/me/signup/finish') {
        api.newAccount = false;
        return json(200, { ok: true });
      }
      if (p === '/v1/me/contacts/start') return json(202, { ok: true, codeId: 'cod_2' });
      if (p === '/v1/me/contacts/finish') {
        if (body.code !== '123456') return json(400, { ok: false, code: 'invalid', field: 'code', message: "That code isn't right." });
        api.security = { ...api.security, phone: { last2: '78' }, missing: [], moneyReady: true, fixes: (api.security.fixes as string[]).filter((f) => f !== 'add-phone') };
        return json(200, { ok: true });
      }
      if (p === '/v1/passport') return json(200, { ok: true, stamps: api.stamps, moments: api.moments });
      if (p === '/v1/gifs' && method === 'GET') {
        const g = api.gifs;
        return json(200, g ? { ok: true, available: true, credit: 'Powered by TEST', gifs: g } : { ok: true, available: false, credit: null, gifs: [] });
      }
      if (p === '/v1/me/mentions' && method === 'POST') {
        const names = ((body as { names?: string[] } | null)?.names ?? []).map((n) => n.toLowerCase());
        return json(200, { ok: true, names: names.filter((n) => !api.cannotMention.includes(n) && n !== 'nobody.here'), cannot: names.filter((n) => api.cannotMention.includes(n)) });
      }
      if (p === '/v1/notifications' && method === 'GET') return json(200, { ok: true, items: api.notes, unread: api.notes.filter((n) => n.unread).length });
      if (p === '/v1/notifications/read' && method === 'POST') return json(200, { ok: true });
      if (p === '/v1/exchanges' && method === 'GET') return json(200, { ok: true, exchanges: api.exchanges });
      if (p === '/v1/friends' && method === 'GET') return json(200, { ok: true, friends: api.friends });
      if (p === '/v1/meet' && method === 'GET') return json(200, { ok: true, people: api.meetPeople, youAreShown: api.meetSettings.visible });
      if (p === '/v1/me/meet' && method === 'GET') return json(200, { ok: true, ...api.meetSettings });
      if (p === '/v1/me/meet' && method === 'PUT') {
        api.meetSettings = { ...api.meetSettings, ...(body as Partial<typeof api.meetSettings>) };
        return json(200, { ok: true });
      }
      if (p === '/v1/spotlight' && method === 'GET') return json(200, { ok: true, available: api.spotlight });
      if (p === '/v1/me/keep-up' && method === 'GET') return json(200, { ok: true, keepingUpWith: api.keeping, withYou: api.withYou });
      // The YuhYarns rows: one YuhYarn up now from each person kept up with (YuhHome and YuhVids, owner 2026-12-19).
      if (p === '/v1/videos/sets' && u.searchParams.get('kind') === 'keep-up' && u.searchParams.get('format') === 'yarns' && !u.searchParams.get('creator'))
        return json(200, { ok: true, set: { format: 'yarns', kind: 'keep-up', size: 20, countries: 1, complete: false, items: api.keeping.map((k, i) => ({ id: `vid_yarn_${i}`, format: 'yarns', seconds: 20, aspect: 0.5625, title: null, description: null, country: null, language: 'en', creator: { ...k, country: (k as { country?: string | null }).country ?? null }, copies: { main: { bytes: 1, height: 720 }, small: null }, comments: 'everyone', postedAt: `2026-12-19T0${Math.min(9, i)}:00:00.000Z`, hashtags: [] })) } });
      if (p === '/v1/me/lock-key') return json(200, { ok: true, key: Buffer.alloc(32, 9).toString('base64url') });
      if (/^\/v1\/videos\/[^/]+\/taking-part$/.test(p)) return json(200, { ok: true, taking: api.takingPart.includes(String(u.searchParams.get('username') ?? '').replace(/^@/, '').toLowerCase()) });
      if (p === '/v1/me/lists' || /^\/v1\/people\/[^/]+\/lists$/.test(p)) {
        const built = [
          { id: 'later', kind: 'later', name: null, visibility: 'private', count: 0, cover: null },
          { id: 'favourites', kind: 'favourites', name: null, visibility: 'private', count: 2, cover: null },
        ];
        return json(200, { ok: true, lists: [...built, ...api.lists], holding: [] });
      }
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
      if (p === '/v1/drops/available' && method === 'GET') return json(200, { ok: true, available: api.dropsAvailable });
      if (p === '/v1/now' && method === 'GET')
        return json(200, { ok: true, open: api.nowOpen, preview: true, ageChecked: api.ageChecked, plus: false, gender: null, genderMatching: { open: api.nowGenderOpen }, callsLeftToday: null, quality: { wifi: 360, mobile: 360 }, ads: true, call: null });
      if (p === '/v1/now/queue' && method === 'POST')
        return json(200, api.nowMatch ? { ok: true, state: 'matched', call: { id: 'nwc_1', startedAt: '2026-12-10T10:00:00.000Z', other: { userId: 'usr_x1', username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH', languages: ['en'] }, youReady: false, theyReady: false, ended: null, makesOffer: true } } : { ok: true, state: 'waiting' });
      if (p === '/v1/go/people' && method === 'GET') return json(200, { ok: true, people: api.goPeople });
      if (p === '/v1/go/calls' && method === 'POST') {
        if (api.goNoCall) return json(200, { ok: true });
        const to = api.goPeople.find((x) => x.userId === (body as { to?: string })?.to);
        if (!to) return json(403, { ok: false, code: 'forbidden', message: 'You can call people who keep up with you too.' });
        api.callNow = { id: 'nwc_go1', kind: 'go', ringing: true, youCalled: true, answeredAt: null, startedAt: '2026-12-16T10:00:00.000Z', other: { ...to, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: true };
        return json(200, { ok: true, call: { id: 'nwc_go1', kind: 'go', ringing: true, youCalled: true, answeredAt: null, startedAt: '2026-12-16T10:00:00.000Z', other: { ...to, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: true } });
      }
      if (p.startsWith('/v1/drops')) {
        const said = api.m2(method, p + u.search, body);
        if (said) return json(said[0], { ok: said[0] < 400, ...said[1] });
      }
      if (p.startsWith('/v1/learn/') || p.startsWith('/v1/explore/')) {
        const said = api.m4(method, p + u.search, body);
        if (said) return json(said[0], { ok: said[0] < 400, ...said[1] });
      }
      if (p === '/v1/events' || p.startsWith('/v1/events/') || p.startsWith('/v1/events?')) {
        const path = p.split('?')[0]!;
        if (method !== 'GET') api.eventActions.push({ path, method, body });
        const id = path.split('/')[3];
        const ev = api.events.find((e) => e.id === id) as Record<string, unknown> | undefined;
        if (path === '/v1/events' && method === 'GET') {
          const view = new URLSearchParams(p.split('?')[1] ?? '').get('view');
          return json(200, { ok: true, events: api.events.filter((e) => (view === 'going' ? e.youAreGoing : view === 'hosting' ? e.youAreHost : true)) });
        }
        if (path === '/v1/events' && method === 'POST') {
          const b = body as Record<string, unknown>;
          const made = { id: 'yev_new', title: b.title, about: b.about || null, topic: b.topic, place: b.place, language: b.language, startsAt: b.startsAt, minutes: b.minutes, audience: b.audience, host: { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' }, youAreHost: true, youAreGoing: false, full: false, live: false, canOpen: false, cancelled: false, ended: false, removed: false, counts: { going: 0, attended: 0, capacity: 100 } };
          api.events.push(made);
          return json(200, { ok: true, event: made });
        }
        if (!ev) return json(404, { ok: false, code: 'notFound', message: 'This event is not available.' });
        const action = path.split('/').slice(4).join('/');
        if (!action && method === 'GET') return json(200, { ok: true, event: ev });
        if (action === 'going') {
          ev.youAreGoing = (body as { on?: boolean })?.on !== false;
          return json(200, { ok: true, event: ev });
        }
        if (action === 'room') return json(200, { ok: true, room: api.eventRoom, event: ev });
        if (action === 'enter' || action === 'start') return json(200, { ok: true, room: api.eventRoom });
        if (action === 'hand' && api.eventRoom) {
          api.eventRoom = { ...api.eventRoom, yourHand: (body as { up?: boolean })?.up !== false };
          return json(200, { ok: true, room: api.eventRoom });
        }
        if (action === 'stage/answer' && api.eventRoom) {
          const yes = (body as { yes?: boolean })?.yes === true;
          api.eventRoom = { ...api.eventRoom, youInvited: false, youOnStage: yes, yourHand: false };
          return json(200, { ok: true, room: api.eventRoom });
        }
        if (['leave', 'end', 'report', 'block'].includes(action)) {
          if (action !== 'report') api.eventRoom = null;
          return json(200, { ok: true });
        }
        return json(200, { ok: true, room: api.eventRoom });
      }
      if (p === '/v1/me/points' && method === 'GET') return json(200, { ok: true, ...api.wallet });
      if (p.startsWith('/v1/gifts/') && p.endsWith('/offer') && method === 'GET') {
        if (api.gifts.offerHold) await api.gifts.offerHold;
        // Wingmedal in Nigeria (band C): 35 cents, 350 YuhPoints; Thanks free.
        const free = p.includes('/thanks/');
        return json(200, { ok: true, gift: p.split('/')[3], currency: 'USD', owned: 0, eachCents: free ? 0 : 35, pack: free ? 1 : 3, totalCents: free ? 0 : 105, points: free ? 0 : 350, balance: api.gifts.balance, pointsOpen: api.gifts.pointsOpen, confirm: false });
      }
      if (p === '/v1/gifts/send' && method === 'POST') {
        const b = (body ?? {}) as Record<string, unknown>;
        const cost = b.gift === 'thanks' ? 0 : 350;
        if (api.gifts.needsConfirmFrom !== null && cost >= api.gifts.needsConfirmFrom && b.confirm !== true) return json(200, { ok: true, sent: false, needsConfirm: true, points: cost });
        if (cost > api.gifts.balance) return json(409, { ok: false, code: 'conflict', message: `You need ${cost} YuhPoints for this gift.` });
        api.gifts.sent.push(b);
        api.gifts.balance -= cost;
        return json(200, { ok: true, sent: true, sendId: `gsd_${api.gifts.sent.length}`, gift: b.gift, points: cost, held: false, balance: api.gifts.balance });
      }
      if (p === '/v1/me/gifts/choice' && method === 'POST') {
        api.giftChoice.push((body as { choice: string }).choice);
        return json(200, { ok: true, choice: (body as { choice: string }).choice });
      }
      if (p === '/v1/me/points/cash-out' && method === 'POST') {
        if (!api.confirmed) return json(403, { ok: false, code: 'confirmNeeded', message: "Confirm it's you to make this change." });
        api.cashOuts.push(body as Record<string, unknown>);
        const pts = (body as { points: number }).points;
        const amount = Math.floor((pts * 1000) / 10000);
        api.wallet = { ...api.wallet, cashable: 0, cashOut: { ...(api.wallet.cashOut as object), thisMonth: { points: pts, amountMinor: amount, status: 'requested' } } };
        return json(200, { ok: true, payoutId: 'pyo_1', points: pts, amountMinor: amount, currency: 'USD', status: 'requested' });
      }
      if (p === '/v1/kin' || p.startsWith('/v1/kin/') || p.startsWith('/v1/kin?')) {
        const path = p.split('?')[0]!;
        if (path.endsWith('/translate')) return json(200, { ok: true, said: [] });
        if (method !== 'GET') api.kinActions.push({ path, method, body });
        const me = { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' };
        if (path === '/v1/kin') return json(200, { ok: true, groups: api.kinGroups });
        if (path === '/v1/kin/proposals' && method === 'POST') {
          const b = body as { interest: string; name: string };
          api.kinMine.unshift({ id: 'kin_p1', interest: b.interest, name: b.name, state: 'waiting', reason: null });
          return json(200, { ok: true, id: 'kin_p1' });
        }
        if (path === '/v1/kin/proposals/mine') return json(200, { ok: true, proposals: api.kinMine });
        const parts = path.split('/');
        const g = api.kinGroups.find((x) => x.id === parts[3]);
        if (!g) return json(404, { ok: false, code: 'notFound', message: 'This group is not available.' });
        const posts = (api.kinPosts[g.id as string] ??= []);
        const action = parts.slice(4).join('/');
        if (!action) return json(200, { ok: true, group: g, spaces: [], events: [] });
        if (action === 'join' || action === 'leave') {
          g.joined = action === 'join';
          return json(200, { ok: true, group: g });
        }
        if (action === 'posts' && method === 'POST') {
          posts.unshift({ id: `kpo_${posts.length + 1}`, author: me, body: (body as { body: string }).body, at: '2026-12-16T10:00:00.000Z', yours: true });
          return json(200, { ok: true, id: 'kpo_x' });
        }
        if (action === 'posts') return json(200, { ok: true, posts: posts.map((x) => ({ ...x, replies: (api.kinReplies[x.id as string] ?? []).length })), announcements: api.kinNews });
        const talk = action.startsWith('posts/') && action.endsWith('/replies') ? (api.kinReplies[parts[5]!] ??= []) : null;
        if (talk && method === 'POST') {
          const b = body as { body: string; to?: string };
          talk.push({ id: `krp_${talk.length + 1}`, author: me, replyTo: b.to ? (talk.find((x) => x.id === b.to)?.author ?? null) : null, body: b.body, at: '2026-12-16T10:05:00.000Z', yours: true });
          return json(200, { ok: true, id: 'krp_x' });
        }
        if (talk) return json(200, { ok: true, more: false, replies: talk });
        return json(200, { ok: true });
      }
      if (p === '/v1/spaces' || p.startsWith('/v1/spaces/') || p.startsWith('/v1/spaces?')) {
        const path = p.split('?')[0]!;
        if (method !== 'GET') api.spaceActions.push({ path, method, body });
        const parts = path.split('/');
        const sp = api.spaces.find((x) => x.id === parts[3]) as Record<string, unknown> | undefined;
        const me = { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' };
        const all = { read: true, post: true, reply: true, library: true, events: true, moderate: true, invite: true, manage: true, delete: true };
        if (path === '/v1/spaces' && method === 'GET') {
          const mine = new URLSearchParams(p.split('?')[1] ?? '').get('view') === 'mine';
          return json(200, { ok: true, spaces: api.spaces.filter((x) => (mine ? x.yourRole : x.access !== 'invitation' || x.yourRole)) });
        }
        if (path === '/v1/spaces' && method === 'POST') {
          const b = body as Record<string, unknown>;
          const made = { id: 'spc_new', name: b.name, about: b.about || null, type: b.type, access: b.access, places: b.places, languages: b.languages, rules: b.rules, createdAt: '2026-12-16T10:00:00.000Z', founder: me, yourRole: 'founder', can: all, requested: false, invited: false, banned: false, notify: { discussions: true, events: true } };
          api.spaces.push(made);
          return json(200, { ok: true, space: made });
        }
        if (!sp) return json(404, { ok: false, code: 'notFound', message: 'This space is not available.' });
        const stuff = (api.spaceStuff[sp.id as string] ??= { posts: [], discussions: [], replies: {}, library: [], members: [], events: [], requests: [], reported: [], messages: [] });
        const action = parts.slice(4).join('/');
        if (!action && method === 'GET') return json(200, { ok: true, space: sp });
        if (action === 'join') {
          const asks = sp.access === 'approval' && !sp.invited;
          if (asks) sp.requested = true;
          else {
            sp.yourRole = sp.access === 'read-only' ? 'guest' : 'member';
            sp.invited = false;
            sp.can = { ...all, post: sp.access !== 'read-only', reply: sp.access !== 'read-only', library: false, events: false, moderate: false, invite: false, manage: false, delete: false };
          }
          return json(200, { ok: true, state: asks ? 'requested' : 'member', space: sp });
        }
        if (action === 'posts' && method === 'GET') return json(200, { ok: true, posts: stuff.posts });
        if (action === 'posts') {
          stuff.posts.unshift({ id: `spp_${stuff.posts.length + 1}`, author: me, body: (body as { body: string }).body, at: '2026-12-16T10:00:00.000Z', hidden: false, yours: true });
          return json(200, { ok: true, id: 'spp_x' });
        }
        if (action === 'discussions' && method === 'GET') return json(200, { ok: true, discussions: stuff.discussions });
        if (action === 'discussions') {
          const b = body as { title: string; body: string };
          const d = { id: `dsc_${stuff.discussions.length + 1}`, title: b.title, body: b.body, author: me, at: '2026-12-16T10:00:00.000Z', lastAt: '2026-12-16T10:00:00.000Z', pinned: false, locked: false, hidden: false, yours: true };
          stuff.discussions.unshift(d);
          return json(200, { ok: true, id: d.id });
        }
        if (parts[4] === 'discussions' && parts[5]) {
          const d = stuff.discussions.find((x) => x.id === parts[5]);
          if (!d) return json(404, { ok: false, code: 'notFound', message: 'This discussion is not available.' });
          const replies = (stuff.replies[parts[5]] ??= []);
          if (parts[6] === 'replies') {
            replies.push({ id: `spr_${replies.length + 1}`, author: me, body: (body as { body: string }).body, at: '2026-12-16T10:01:00.000Z', hidden: false, yours: true });
            return json(200, { ok: true, id: 'spr_x' });
          }
          return json(200, { ok: true, discussion: d, replies });
        }
        if (action === 'moderate') {
          const b = body as { kind: string; itemId: string; action: string; on?: boolean };
          const d = stuff.discussions.find((x) => x.id === b.itemId);
          if (d && b.action === 'lock') d.locked = b.on !== false;
          if (d && b.action === 'pin') d.pinned = b.on !== false;
          return json(200, { ok: true });
        }
        if (action === 'library' && method === 'GET') return json(200, { ok: true, items: stuff.library });
        if (action === 'members') return json(200, { ok: true, members: stuff.members });
        if (action === 'events') return json(200, { ok: true, events: stuff.events });
        if (action === 'moderation') return json(200, { ok: true, requests: stuff.requests, reported: stuff.reported, messages: stuff.messages });
        const live = (api.spaceLive[sp.id as string] ??= { channels: [{ id: 'chn_gen', name: 'General', general: true }], messages: {}, rooms: [] });
        if (action === 'channels' && method === 'GET') return json(200, { ok: true, channels: live.channels, canWrite: (sp.can as Record<string, boolean>)?.chat !== false, canManage: Boolean((sp.can as Record<string, boolean>)?.channels) });
        if (action === 'channels' && method === 'POST') {
          const c = { id: `chn_${live.channels.length}`, name: (body as { name: string }).name, general: false };
          live.channels.push(c);
          return json(200, { ok: true, channel: c });
        }
        if (parts[4] === 'channels' && parts[6] === 'messages') {
          const list = (live.messages[parts[5]!] ??= []);
          if (method === 'POST') {
            list.push({ id: `msg_${list.length + 1}`, author: me, body: (body as { body: string }).body, at: '2026-12-16T10:00:00.000Z', hidden: false, yours: true });
            return json(200, { ok: true, id: 'msg_x' });
          }
          const after = new URLSearchParams(p.split('?')[1] ?? '').get('after');
          const i = after ? list.findIndex((x) => x.id === after) + 1 : 0;
          const page = list.slice(i);
          return json(200, { ok: true, messages: page, last: page.at(-1)?.id ?? after ?? null });
        }
        if (action === 'rooms' && method === 'GET') return json(200, { ok: true, canOpen: Boolean((sp.can as Record<string, boolean>)?.rooms), rooms: live.rooms });
        const roomView = (id: string, title: string, host: boolean) => ({ eventId: id, roomId: id, spaceId: sp.id, title, live: true, youAreHost: host, youInRoom: true, youOnStage: host, yourHand: false, youInvited: false, stage: [{ ...me, isHost: host, isYou: host }], hands: [], inRoom: host ? 1 : null });
        if (action === 'rooms' && method === 'POST') {
          const room = { id: 'srm_1', title: (body as { title: string }).title, openedAt: '2026-12-16T10:00:00.000Z', openedBy: me, yours: true };
          live.rooms.push(room);
          return json(200, { ok: true, room: roomView(room.id, room.title, true) });
        }
        if (parts[4] === 'rooms' && parts[5]) {
          const room = live.rooms.find((x) => x.id === parts[5]);
          if (!room) return json(404, { ok: false, code: 'notFound', message: 'This room is not available.' });
          if (parts[6] === 'leave' || parts[6] === 'end') {
            live.rooms = live.rooms.filter((x) => x !== room);
            return json(200, { ok: true });
          }
          return json(200, { ok: true, room: roomView(room.id as string, room.title as string, Boolean(room.yours)) });
        }
        if (action.startsWith('requests/')) {
          stuff.requests = stuff.requests.filter((x) => (x.person as { userId: string }).userId !== parts[5]);
          return json(200, { ok: true });
        }
        return json(200, { ok: true, space: sp });
      }
      if (p === '/v1/go/rooms' && method === 'POST') {
        const ids = ((body as { people?: string[] })?.people ?? []) as string[];
        const me = { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH', state: 'in', onBreak: false, isHost: true, isYou: true };
        const awayIds = ids.filter((id) => (api.goneAway ?? []).includes(id));
        const rung = ids.filter((id) => !awayIds.includes(id)).map((id) => ({ ...(api.goPeople.find((x) => x.userId === id) ?? { userId: id, username: null, displayName: null, country: null }), state: 'ringing', onBreak: false, isHost: false, isYou: false }));
        api.room = { id: 'rom_1', kind: 'group', startedAt: new Date().toISOString(), youAreHost: true, yourState: 'in', answeredAt: null, youJoinedAt: new Date().toISOString(), youBreak: false, wrapUntil: null, videoSecondsLeft: 3600, people: [me, ...rung], ended: null };
        return json(200, { ok: true, room: api.room, away: awayIds });
      }
      if (p.startsWith('/v1/go/rooms/') && method === 'GET') return api.room ? json(200, { ok: true, room: api.room }) : json(404, { ok: false, code: 'notFound', message: 'This call has ended.' });
      if (p.startsWith('/v1/go/rooms/') && method === 'POST') {
        const action = p.split('/').pop()!;
        api.roomActions.push({ action, body });
        if (action === 'join' && api.roomInvite) {
          api.room = { id: api.roomInvite.roomId, kind: 'group', startedAt: new Date().toISOString(), youAreHost: false, yourState: 'in', answeredAt: new Date().toISOString(), youJoinedAt: new Date().toISOString(), youBreak: false, wrapUntil: null, videoSecondsLeft: 3600, people: [{ ...(api.roomInvite.host as object), state: 'in', onBreak: false, isHost: true, isYou: false }, { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH', state: 'in', onBreak: false, isHost: false, isYou: true }], ended: null };
          api.roomInvite = null;
          return json(200, { ok: true, room: api.room });
        }
        if (action === 'decline') api.roomInvite = null;
        if (['leave', 'end', 'report', 'block'].includes(action)) api.room = null;
        return json(200, { ok: true, room: api.room, ...(action === 'take' ? { as: api.takenAs ?? { camera: true, mic: true } } : {}) });
      }
      if (p === '/v1/go/ringing' && method === 'GET') {
        const c = api.ringing ?? (api.callNow?.ringing && !api.callNow.youCalled ? api.callNow : null);
        return json(200, { ok: true, call: c, invite: c ? null : api.roomInvite, moving: api.moving, movingRoom: api.movingRoom });
      }
      if (p === '/v1/now/call' && method === 'GET') return json(200, { ok: true, call: api.callNow, signals: [], lastCall: api.lastCall, invite: api.callNow ? null : api.roomInvite });
      if (p.startsWith('/v1/now/calls/') && p.endsWith('/answer') && method === 'POST') {
        if (api.ringing) {
          api.callNow = api.ringing;
          api.ringing = null;
        }
        const answered = api.callNow ? { ...api.callNow, ringing: false, answeredAt: new Date().toISOString() } : null;
        api.callNow = answered;
        return json(200, { ok: true, call: answered });
      }
      // A weak connection (registers/calls.v1.json weakConnection): weak counts down 5 s; false brings video back.
      if (p.startsWith('/v1/now/calls/') && p.endsWith('/connection') && method === 'POST' && api.callNow) {
        const b = (body as { weak?: boolean; keep?: boolean } | null) ?? {};
        if (b.keep) api.callNow = { ...api.callNow, youWeakFrom: null, theyWeakFrom: null, videoKept: true };
        else api.callNow = { ...api.callNow, youWeakFrom: b.weak ? (api.callNow.youWeakFrom ?? new Date(Date.now() + 5000).toISOString()) : null };
        return json(200, { ok: true, call: api.callNow });
      }
      if (p.startsWith('/v1/now/calls/') && p.endsWith('/ready') && method === 'POST')
        return json(200, { ok: true, call: { id: 'nwc_1', startedAt: '2026-12-10T10:00:00.000Z', other: { userId: 'usr_x1', username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH', languages: ['en'] }, youReady: true, theyReady: true, ended: null, makesOffer: true } });
      if (p.startsWith('/v1/now/calls/') && method === 'POST') return json(200, { ok: true });
      if (p.startsWith('/v1/now/calls/') && method === 'GET') return json(200, { ok: true, call: null, signals: [] });
      if (p === '/v1/now/queue' && method === 'DELETE') return json(200, { ok: true });
      return json(404, { ok: false, code: 'notFound', message: 'Not found' });
    },
  };
  return api;
}

/** A device and a YuhShi API that live in memory, so the whole app can be driven in tests. */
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
  ageChecked: boolean;
  ops: Array<{ opId: string; type: string }>;
  outsideProviders: string[];
  newAccount: boolean;
  security: Record<string, unknown>;
  confirmed: boolean;
  frozen: boolean;
  /** The two-step check (2FA) is on for the account: sign-ins without the trusted-device note get a ticket. */
  twoStepOn: boolean;
  /** World's and Keep Ups' data: passport stamps, YuhShis, the people kept up with and how many keep up with you. */
  stamps: Array<{ country: string; kind: string; awardedAt: string }>;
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
  goPeople: Array<{ userId: string; displayName: string | null; username: string | null; country: string | null }>;
  /** YuhGo: the call the server returns for GET /v1/now/call (one coming in, or yours once answered). */
  callNow: Record<string, unknown> | null;
  /** YuhGo: how the last call ended, when there is none now. */
  lastCall: Record<string, unknown> | null;
  /** YuhGo: the server says ok but sends no call (a broken answer the app must survive). */
  goNoCall: boolean;
  /** G-YuhGo: the room the app sees, a group call ringing for you, and what the app asked the room to do. */
  room: Record<string, unknown> | null;
  roomInvite: Record<string, unknown> | null;
  roomActions: { action: string; body: unknown }[];
  /** YuhEvents: the events the app sees, the room, and what the app asked. */
  events: Record<string, unknown>[];
  eventRoom: Record<string, unknown> | null;
  eventActions: { path: string; method: string; body: unknown }[];
}

export function fakeApi(): FakeApi {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const api: FakeApi = {
    calls: [],
    signedIn: false,
    user: { userId: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W', username: 'ama', displayName: 'Ama' },
    ageChecked: false,
    ops: [],
    outsideProviders: [],
    newAccount: false,
    confirmed: false,
    twoStepOn: false,
    stamps: [],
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
    lastCall: null,
    goNoCall: false,
    room: null,
    roomInvite: null,
    roomActions: [],
    events: [],
    eventRoom: null,
    eventActions: [],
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
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      api.calls.push({ method, path: u.pathname + u.search, body });
      const p = u.pathname;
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
      if (p === '/v1/passport') return json(200, { ok: true, stamps: api.stamps });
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
      if (p === '/v1/me/lock-key') return json(200, { ok: true, key: Buffer.alloc(32, 9).toString('base64url') });
      if (/^\/v1\/videos\/[^/]+\/taking-part$/.test(p)) return json(200, { ok: true, taking: api.takingPart.includes(String(u.searchParams.get('username') ?? '').replace(/^@/, '').toLowerCase()) });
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
      if (p === '/v1/go/rooms' && method === 'POST') {
        const ids = ((body as { people?: string[] })?.people ?? []) as string[];
        const me = { userId: 'usr_me', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH', state: 'in', onBreak: false, isHost: true, isYou: true };
        const rung = ids.map((id) => ({ ...(api.goPeople.find((x) => x.userId === id) ?? { userId: id, username: null, displayName: null, country: null }), state: 'ringing', onBreak: false, isHost: false, isYou: false }));
        api.room = { id: 'rom_1', kind: 'group', startedAt: new Date().toISOString(), youAreHost: true, yourState: 'in', answeredAt: null, youJoinedAt: new Date().toISOString(), youBreak: false, wrapUntil: null, videoSecondsLeft: 3600, people: [me, ...rung], ended: null };
        return json(200, { ok: true, room: api.room });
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
        return json(200, { ok: true, room: api.room });
      }
      if (p === '/v1/now/call' && method === 'GET') return json(200, { ok: true, call: api.callNow, signals: [], lastCall: api.lastCall, invite: api.callNow ? null : api.roomInvite });
      if (p.startsWith('/v1/now/calls/') && p.endsWith('/answer') && method === 'POST') {
        const answered = api.callNow ? { ...api.callNow, ringing: false, answeredAt: new Date().toISOString() } : null;
        api.callNow = answered;
        return json(200, { ok: true, call: answered });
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

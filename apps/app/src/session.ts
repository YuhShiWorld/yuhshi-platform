/**
 * The signed-in person on this device and their offline engine (W2). Opens signed in even with no
 * connection, sends waiting work whenever the connection allows, and brings back work they kept locked
 * on a shared phone once YuhShi hands over their lock key.
 */
import type { ConnectionMode } from '@yuhshi/contracts';
import { aesGcmSealer, httpSender, MemoryMediaFiles, MemoryStore, sizeOf, SyncEngine, TABLES, type Table, type LocalStore, type QueuedOp, type Sealer, type WaitingChoice, type DraftChoice } from '@yuhshi/sync';
import { createApi, type Api } from './api';
import type { Platform } from './platform';
import { bytesUsed, clearDownloads } from './downloads';
import { forgetClips } from './create/camera/clips';
import { copyMayGo, draftMayGo } from '@yuhshi/registers/this-device';

export interface Me {
  userId: string;
  username: string | null;
  displayName: string | null;
  ageChecked: boolean;
  /** The country the person lives in, for stamps and matching (changes at most once every 30 days). */
  country?: string | null;
  /** Languages the person shows for Shared language. */
  languages?: string[];
  /** False while sign-up is still going (Sign-Up and Sign-In Framework): only the sign-up steps open. */
  signupComplete?: boolean;
  /** The name in the person's own script, beside the Latin one (edits register). */
  displayNameScript?: string | null;
  /** A name pronunciation clip is on the profile. */
  pronunciation?: boolean;
  /** The next allowed changes (owner, 2026-12-09): shown before renaming. Dates are YYYY-MM-DD; null is "now". */
  changes?: { displayNameNext: string | null; usernameNext: string | null; usernameFree: boolean; usernameUndo: { from: string; until: string } | null; countryNext: string | null } | null;
  /** When the account was finished (HOME: someone counts as new for 7 days). */
  joinedAt?: string | null;
}

type MeData = { userId: string; username: string | null; displayName: string | null; ageChecked: boolean; country?: string | null; languages?: string[]; signupComplete?: boolean; displayNameScript?: string | null; pronunciation?: boolean; changes?: Me['changes']; joinedAt?: string | null };
const meFrom = (d: MeData): Me => ({ userId: d.userId, username: d.username, displayName: d.displayName, ageChecked: d.ageChecked, country: d.country ?? null, languages: d.languages ?? [], signupComplete: d.signupComplete !== false, displayNameScript: d.displayNameScript ?? null, pronunciation: d.pronunciation === true, changes: d.changes ?? null, joinedAt: d.joinedAt ?? null });

export type SessionStatus = 'starting' | 'signed-out' | 'signed-in';

export interface OutboxSummary {
  waiting: number;
  attention: number;
  items: QueuedOp[];
}

export interface Snapshot {
  status: SessionStatus;
  me: Me | null;
  connection: ConnectionMode;
  outbox: OutboxSummary;
  /** Last time a send was tried and what stopped it, in plain terms. */
  stopped: 'offline' | 'network' | 'signed-out' | 'server' | null;
  /** IndexedDB was not available (private browsing): work lasts for this visit only. */
  storageTemporary: boolean;
}

/** The device's pointer to who is signed in, kept in yuhshi.db:data so the app opens offline. */
const CURRENT = 'device:current';
const SYNC_EVERY_MS = 30_000;

export type Held = { media: number; copies: number; drafts: number; cart: boolean; waiting: number };

export class AppSession {
  readonly api: Api;
  private token: string | null = null;
  private store: LocalStore | null = null;
  private engine: SyncEngine | null = null;
  private sealer: Sealer | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;
  snapshot: Snapshot;

  constructor(
    private platform: Platform,
    private opts: { lite: () => boolean; mediaOnWeak: () => boolean },
  ) {
    this.api = createApi({ base: platform.apiBase, fetch: platform.fetch, token: () => this.token });
    this.snapshot = {
      status: 'starting',
      me: null,
      connection: platform.connection(),
      outbox: { waiting: 0, attention: 0, items: [] },
      stopped: null,
      storageTemporary: false,
    };
  }

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };
  getSnapshot = () => this.snapshot;

  private set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const cb of this.listeners) cb();
  }

  /** Before the first signed-in screen: who is signed in on this device, from YuhShi or, offline, from the device. */
  async start(): Promise<void> {
    this.store = await this.platform.openStore();
    this.set({ storageTemporary: this.store instanceof MemoryStore });
    this.token = await this.platform.session.get();
    this.unsubscribe = this.platform.onConnectionChange(() => {
      this.set({ connection: this.platform.connection() });
      void this.sync();
    });
    if (this.platform.kind === 'native' && !this.token) return this.set({ status: 'signed-out' });
    const res = await this.api.get<Me & { ok: true }>('/v1/me');
    if (res.ok) return this.begin(meFrom(res.data));
    if (res.kind === 'offline' || res.kind === 'server') {
      const saved = await this.store.get<Me>('data', CURRENT);
      if (saved) return this.begin(saved);
    }
    this.set({ status: 'signed-out' });
  }

  /** After any successful sign-in. Phones keep the token in the secure store; the web has the cookie. */
  async signedIn(result: { userId: string; sessionToken?: string }): Promise<void> {
    if (this.platform.kind === 'native' && result.sessionToken) {
      this.token = result.sessionToken;
      await this.platform.session.set(result.sessionToken);
    }
    const me = await this.api.get<Me & { ok: true }>('/v1/me');
    await this.begin(me.ok ? meFrom(me.data) : { userId: result.userId, username: null, displayName: null, ageChecked: false, signupComplete: (result as { signupComplete?: boolean }).signupComplete !== false });
  }

  private async begin(me: Me) {
    await this.store!.put('data', CURRENT, me);
    this.engine = new SyncEngine(this.store!, new MemoryMediaFiles(), { ownerId: me.userId, lite: this.opts.lite() });
    this.set({ status: 'signed-in', me });
    await this.unlock();
    await this.refresh();
    this.timer ??= setInterval(() => void this.sync(), SYNC_EVERY_MS);
    void this.sync();
  }

  /** Locked work comes back only with the owner's key from YuhShi; until then it stays sealed. */
  private async unlock() {
    if (!this.engine) return;
    if (!this.sealer) {
      const key = await this.api.get<{ key: string }>('/v1/me/lock-key');
      if (key.ok) this.sealer = aesGcmSealer(key.data.key);
    }
    await this.engine.start(this.sealer ?? undefined);
  }

  /** The account's sealer for files kept on the device (Download for later); null until YuhShi has handed over the key. */
  async fileSealer(): Promise<Sealer | null> {
    if (!this.sealer && this.engine) {
      const key = await this.api.get<{ key: string }>('/v1/me/lock-key');
      if (key.ok) this.sealer = aesGcmSealer(key.data.key);
    }
    return this.sealer;
  }

  /** After a change to names or username: the latest from YuhShi, kept for offline starts. */
  async refreshMe() {
    const r = await this.api.get<Me & { ok: true }>('/v1/me');
    if (!r.ok || !this.store) return;
    const me: Me = meFrom(r.data);
    await this.store.put('data', CURRENT, me);
    this.set({ me });
  }

  /** Small things this person's screens keep for offline starts (yuhshi.db data), keyed per person. */
  async keep(key: string, value: unknown): Promise<void> {
    const me = this.snapshot.me;
    if (this.store && me) await this.store.put('data', `${me.userId}:${key}`, value);
  }
  async kept<T>(key: string): Promise<T | null> {
    const me = this.snapshot.me;
    if (!this.store || !me) return null;
    return (await this.store.get<T>('data', `${me.userId}:${key}`)) ?? null;
  }

  /** Clear space: media already sent is removed; anything waiting to be sent stays. Returns the bytes freed. */
  /** Drafts kept as people make things (W2): Back, a closed app or a dead battery never loses work. */
  async saveDraft(id: string, kind: string, body: Record<string, unknown>): Promise<boolean> {
    return this.engine ? (await this.engine.drafts.save(id, kind, body)).ok : false;
  }
  async drafts(kind: string): Promise<Array<{ id: string; body: Record<string, unknown>; updatedAt: string }>> {
    return this.engine ? (await this.engine.drafts.list(kind)).map((d) => ({ id: d.id, body: d.body, updatedAt: d.updatedAt })) : [];
  }
  async removeDraft(id: string): Promise<void> {
    await this.engine?.drafts.remove(id);
  }

  /** What this person's work and copies on this device hold, for Settings › This device. `waiting` is never removed there. */
  async held(): Promise<Held | null> {
    if (!this.store || !this.engine || !this.snapshot.me) return null;
    const mine = `${this.snapshot.me.userId}:`;
    const drafts = await this.engine.drafts.list();
    const data = (await this.store.all('data')).filter((r) => r.key.startsWith(mine)).map((r) => ({ name: r.key.slice(mine.length), bytes: sizeOf(r.value), value: r.value }));
    const media = (await this.store.all<{ ownerId: string; bytes: number; pendingUpload?: boolean }>('media')).map((r) => r.value).filter((m) => m.ownerId === this.snapshot.me?.userId);
    const sum = (l: ReadonlyArray<{ bytes: number }>) => l.reduce((n, x) => n + x.bytes, 0);
    const reports = data.find((d) => d.name === 'safety:waiting')?.value;
    const steps = data.find((d) => d.name === 'learn-progress')?.value;
    return {
      media: sum(media.filter((m) => !m.pendingUpload)),
      copies: sum(data.filter((d) => copyMayGo(d.name))),
      drafts: sum(drafts.filter((d) => draftMayGo(d.kind))),
      cart: data.some((d) => d.name === 'cart'),
      waiting: (await this.engine.outbox.list()).length + drafts.filter((d) => !draftMayGo(d.kind)).length + (Array.isArray(reports) ? reports.length : 0) + (steps && typeof steps === 'object' ? Object.keys(steps).length : 0),
    };
  }
  /** Removes one kind of it. What waits to be sent stays, whatever is asked. */
  async letGo(kind: 'media' | 'copies' | 'drafts'): Promise<void> {
    if (!this.store || !this.engine || !this.snapshot.me) return;
    if (kind === 'media') await this.engine.media.clearSpace(Number.MAX_SAFE_INTEGER);
    if (kind === 'copies') {
      const mine = `${this.snapshot.me.userId}:`;
      for (const { key } of await this.store.all('data')) if (key.startsWith(mine) && copyMayGo(key.slice(mine.length))) await this.store.delete('data', key);
    }
    if (kind === 'drafts') {
      for (const d of (await this.engine.drafts.list()).filter((x) => draftMayGo(x.kind))) {
        // A camera draft's recordings are files of their own.
        const clips = (d.body as { clips?: { id?: string }[] }).clips;
        if (Array.isArray(clips)) await forgetClips(clips.flatMap((c) => (c?.id ? [c.id] : [])));
        await this.engine.drafts.remove(d.id);
      }
    }
  }

  async clearSpace(): Promise<number> {
    if (!this.engine) return 0;
    // Downloads for later go too (they can be downloaded again); waiting work never does.
    const downloads = this.snapshot.me ? await bytesUsed(this.snapshot.me.userId).catch(() => 0) : 0;
    await clearDownloads().catch(() => undefined);
    return downloads + (await this.engine.media.clearSpace(Number.MAX_SAFE_INTEGER));
  }

  /** Bytes kept on this device per table, for Storage in Settings. */
  async usage(): Promise<Record<Table, number> | null> {
    if (!this.store) return null;
    const out = {} as Record<Table, number>;
    for (const t of TABLES) out[t] = (await this.store.all(t)).reduce((n, r) => n + sizeOf(r.value), 0);
    return out;
  }

  async refresh() {
    if (!this.engine) return;
    const items = await this.engine.outbox.list();
    this.set({ outbox: { waiting: items.length, attention: items.filter((o) => o.state === 'needs-attention').length, items } });
  }

  /** Sends waiting work when the connection allows. One send at a time. */
  sync(): Promise<void> {
    if (!this.engine || this.snapshot.status !== 'signed-in') return Promise.resolve();
    this.flushing ??= (async () => {
      try {
        if (!this.sealer) await this.unlock();
        const send = httpSender({ base: this.platform.apiBase || this.origin(), fetch: this.platform.fetch, token: () => this.token });
        const summary = await this.engine!.outbox.flush(send, this.platform.connection(), this.opts.mediaOnWeak());
        this.set({ stopped: summary.stopped ?? null });
        if (summary.stopped === 'signed-out') await this.ended();
      } finally {
        this.flushing = null;
        await this.refresh();
      }
    })();
    return this.flushing;
  }

  private origin() {
    return typeof window !== 'undefined' && window.location ? window.location.origin : '';
  }

  /**
   * Saves a change in the outbox and sends it when the connection allows (safety changes go first).
   * Returns false only when the phone is full; the change is then not saved and the screen says so.
   */
  async queue(type: string, subject: string, payload: Record<string, unknown>, priority: 'safety' | 'essential' = 'safety'): Promise<boolean> {
    if (!this.engine) return false;
    const r = await this.engine.outbox.add({ type, subject, payload, priority });
    await this.refresh();
    void this.sync();
    return r.ok;
  }

  async retry(opId: string) {
    await this.engine?.outbox.retry(opId);
    await this.refresh();
    await this.sync();
  }

  async discard(opId: string) {
    await this.engine?.outbox.discard(opId);
    await this.refresh();
  }

  async checkSignOut() {
    return this.engine ? this.engine.checkSignOut() : { waiting: 0, drafts: 0, message: null };
  }

  /**
   * Signs out on this device. Waiting work and drafts follow the person's choices (shared phones, L15).
   * On the web the sign-in cookie can only be removed by YuhShi, so signing out there needs a connection;
   * nothing on the device is touched until it can finish.
   */
  async signOut(choice: { waiting?: WaitingChoice; drafts?: DraftChoice }): Promise<{ ok: true } | { ok: false; reason: 'choose' | 'still-waiting' | 'offline' }> {
    if (!this.engine) return { ok: true };
    if (choice.waiting === 'send-first') {
      await this.sync();
      if ((await this.engine.outbox.list()).length) return { ok: false, reason: 'still-waiting' };
    }
    const check = await this.engine.checkSignOut();
    if ((check.waiting && !choice.waiting) || (check.drafts && !choice.drafts)) return { ok: false, reason: 'choose' };
    if (choice.waiting === 'keep-locked' && !this.sealer) {
      const key = await this.api.get<{ key: string }>('/v1/me/lock-key');
      if (key.ok) this.sealer = aesGcmSealer(key.data.key);
    }
    const res = await this.api.post('/v1/auth/signout');
    if (!res.ok && res.kind !== 'signed-out' && this.platform.kind === 'web') return { ok: false, reason: 'offline' };
    const done = await this.engine.signOut(choice, this.sealer ?? undefined);
    if (!done.ok) return done;
    await this.ended();
    return { ok: true };
  }

  /** The session ended (signed out here or everywhere): forget it on this device. */
  async ended() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.token = null;
    this.sealer = null;
    this.engine = null;
    await this.platform.session.clear();
    this.platform.prefs.remove('yuh_last_place');
    this.platform.prefs.remove('yuh_resume');
    this.platform.prefs.remove('yuh_yarn_trail');
    this.platform.prefs.remove('yuh_ads_less');
    this.platform.prefs.remove('yuh_invite');
    this.platform.prefs.remove('yuh_coming');
    this.platform.prefs.remove('yuh_opportunity');
    this.platform.prefs.remove('yuh_parts');
    // Downloads for later belong to this account only: they go at sign-out (storage register).
    await clearDownloads().catch(() => undefined);
    await this.store?.delete('data', CURRENT);
    this.platform.location.replace('/signin');
    this.set({ status: 'signed-out', me: null, outbox: { waiting: 0, attention: 0, items: [] }, stopped: null });
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.unsubscribe?.();
  }
}

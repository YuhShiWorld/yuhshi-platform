import {
  canMove,
  compareOutbox,
  maySyncNow,
  newId,
  retryDelayMs,
  syncPriorities,
  type ConnectionMode,
  type OutboxOperation,
  type SyncPriority,
  type SyncState,
} from '@yuhshi/contracts';
import { budgetFor } from './budgets';
import type { LocalStore } from './store';
import type { Sealer } from './seal';

/** One piece of work waiting on this device (yuhshi.db:outbox). */
export interface QueuedOp extends OutboxOperation<Record<string, unknown>> {
  ownerId: string;
  type: string;
  subject: string;
  occurredAt: string;
  bytes: number;
  /** Kept on a shared phone after sign-out: hidden from everyone else, resumes when its owner signs in again. */
  locked?: boolean;
  /** While locked: the whole change, sealed with its owner's lock key (see seal.ts). */
  sealed?: string;
  /** The person asked to try again after "needs attention". */
  retryRequested?: boolean;
  /** Plain words from YuhShi about the last try. */
  message?: string;
  code?: string;
}

export interface WireOp {
  opId: string;
  type: string;
  subject: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface OpResult {
  opId: string;
  state: 'delivered' | 'failed' | 'needs-attention';
  code?: string;
  message?: string;
}

export type SendOutcome = { ok: true; results: OpResult[] } | { ok: false; kind: 'network' } | { ok: false; kind: 'signed-out' } | { ok: false; kind: 'server'; retryable: boolean; message?: string };
export type Sender = (ops: WireOp[]) => Promise<SendOutcome>;

export interface FlushSummary {
  sent: number;
  delivered: number;
  waiting: number;
  needsAttention: number;
  stopped?: 'offline' | 'network' | 'signed-out' | 'server';
}

const MAX_BATCH = 100;
/** Stays well under the API's 256 KB body limit. */
const MAX_BATCH_BYTES = 200 * 1024;

/** Worst first: what a single item shows when several of its changes are waiting. */
const SHOW_ORDER: SyncState[] = ['needs-attention', 'failed', 'saved-locally', 'on-its-way', 'submitted', 'delivered'];

export const OUTBOX_WORDS = {
  full: "Your phone's space for waiting work is full. Connect to send what is waiting, then try again. Nothing already saved was removed.",
  dropped: 'The connection dropped. It will be sent when you are back online.',
  retrying: 'Could not send yet. Trying again soon.',
} as const;

/**
 * The outbox (W2, Blueprint §12, E7): every action is saved on the device first and sent when a connection
 * allows, safety first and large media last. Each operation carries its own ID, so the server applies it
 * once only. Waiting work is never removed to make room, and never discarded without the person choosing to.
 */
export class Outbox {
  private listeners = new Set<(op: QueuedOp) => void>();
  private flushing: Promise<FlushSummary> | null = null;

  constructor(
    private store: LocalStore,
    private opts: { ownerId: string; lite: boolean; now?: () => Date },
  ) {}

  private now() {
    return (this.opts.now ?? (() => new Date()))();
  }

  onChange(listener: (op: QueuedOp) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async save(op: QueuedOp) {
    await this.store.put('outbox', op.opId, op);
    for (const l of this.listeners) l(op);
  }

  /** Moves an operation to a new status, only along the allowed paths (contracts: syncTransitions). */
  private async move(op: QueuedOp, to: SyncState, extra: Partial<QueuedOp> = {}) {
    let from = op.state;
    // A server answer arrives through "submitted", so nothing jumps straight to its final status.
    if (from === 'on-its-way' && (to === 'delivered' || to === 'needs-attention')) {
      op.state = 'submitted';
      from = 'submitted';
      await this.save(op);
    }
    if (from !== to && !canMove(from, to)) throw new Error(`Status cannot move from ${from} to ${to}`);
    Object.assign(op, extra, { state: to });
    await this.save(op);
  }

  private async mine(): Promise<QueuedOp[]> {
    return (await this.store.all<QueuedOp>('outbox')).map((r) => r.value).filter((o) => o.ownerId === this.opts.ownerId);
  }

  async bytesUsed(): Promise<number> {
    // The budget covers the whole outbox on this phone, whoever's work it is.
    return (await this.store.all<QueuedOp>('outbox')).reduce((n, r) => n + r.value.bytes, 0);
  }

  /** Saves new work on the device. Refuses honestly when the outbox is full, never by removing anything. */
  async add(input: { type: string; subject: string; payload?: Record<string, unknown>; priority: SyncPriority; occurredAt?: Date }): Promise<{ ok: true; op: QueuedOp } | { ok: false; reason: 'storage-full'; message: string }> {
    if (!syncPriorities.includes(input.priority)) throw new Error(`Unknown priority ${input.priority}`);
    const now = this.now();
    const op: QueuedOp = {
      opId: newId('operation', now.getTime()),
      kind: input.type,
      type: input.type,
      subject: input.subject,
      priority: input.priority,
      payload: input.payload ?? {},
      createdAt: now.toISOString(),
      occurredAt: (input.occurredAt ?? now).toISOString(),
      attempts: 0,
      state: 'saved-locally',
      ownerId: this.opts.ownerId,
      bytes: 0,
    };
    op.bytes = new TextEncoder().encode(JSON.stringify(op)).length + 64;
    if ((await this.bytesUsed()) + op.bytes > budgetFor('yuhshi.db:outbox', this.opts.lite)) {
      return { ok: false, reason: 'storage-full', message: OUTBOX_WORDS.full };
    }
    await this.save(op);
    return { ok: true, op };
  }

  /** Everything still waiting for this person, in the order it will be sent. */
  async list(): Promise<QueuedOp[]> {
    return (await this.mine()).filter((o) => !o.locked).sort(compareOutbox);
  }

  /** The one status to show on an item (a message, an exchange…) that has changes waiting; null when all are sent. */
  async statusOf(subject: string): Promise<SyncState | null> {
    const states = (await this.list()).filter((o) => o.subject === subject).map((o) => o.state);
    return SHOW_ORDER.find((s) => states.includes(s)) ?? null;
  }

  /** "Try again" on something that needs attention (the person may have fixed what was asked). */
  async retry(opId: string) {
    const op = await this.store.get<QueuedOp>('outbox', opId);
    if (!op || op.ownerId !== this.opts.ownerId) return false;
    if (op.state !== 'needs-attention' && op.state !== 'failed') return false;
    op.retryRequested = true;
    delete op.retryAfter;
    await this.save(op);
    return true;
  }

  /** Removes one waiting change, only because the person chose to. */
  async discard(opId: string) {
    const op = await this.store.get<QueuedOp>('outbox', opId);
    if (!op || op.ownerId !== this.opts.ownerId || op.state === 'on-its-way' || op.state === 'submitted') return false;
    await this.store.delete('outbox', opId);
    return true;
  }

  private due(op: QueuedOp, mode: ConnectionMode, allowMediaOnWeak: boolean, now: Date) {
    if (op.locked || !maySyncNow(op.priority, mode, allowMediaOnWeak)) return false;
    if (op.state === 'saved-locally') return !op.retryAfter || op.retryAfter <= now.toISOString();
    if (op.state === 'failed') return !op.retryAfter || op.retryAfter <= now.toISOString();
    if (op.state === 'needs-attention') return !!op.retryRequested;
    return false;
  }

  /** Sends what may go now, in batches, and records every answer. Only one send runs at a time. */
  flush(send: Sender, mode: ConnectionMode, allowMediaOnWeak = false): Promise<FlushSummary> {
    if (!this.flushing) this.flushing = this.doFlush(send, mode, allowMediaOnWeak).finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async doFlush(send: Sender, mode: ConnectionMode, allowMediaOnWeak: boolean): Promise<FlushSummary> {
    const summary: FlushSummary = { sent: 0, delivered: 0, waiting: 0, needsAttention: 0 };
    const finish = async (stopped?: FlushSummary['stopped']) => {
      const left = await this.list();
      summary.waiting = left.filter((o) => o.state !== 'needs-attention').length;
      summary.needsAttention = left.filter((o) => o.state === 'needs-attention').length;
      if (stopped) summary.stopped = stopped;
      return summary;
    };
    if (mode === 'offline') return finish('offline');
    // Anything left "on its way" by a closed app goes back to waiting; the server ignores repeats.
    for (const op of await this.list()) if (op.state === 'on-its-way' || op.state === 'submitted') await this.move(op, op.state === 'submitted' ? 'failed' : 'saved-locally');

    for (;;) {
      const now = this.now();
      const due = (await this.list()).filter((o) => this.due(o, mode, allowMediaOnWeak, now));
      if (!due.length) return finish();
      const batch: QueuedOp[] = [];
      let bytes = 0;
      for (const op of due) {
        if (batch.length >= MAX_BATCH || (batch.length && bytes + op.bytes > MAX_BATCH_BYTES)) break;
        batch.push(op);
        bytes += op.bytes;
      }
      for (const op of batch) await this.move(op, 'on-its-way', { attempts: op.attempts + 1, retryRequested: false });
      const outcome = await send(batch.map((o) => ({ opId: o.opId, type: o.type, subject: o.subject, occurredAt: o.occurredAt, payload: o.payload })));
      summary.sent += batch.length;

      if (!outcome.ok) {
        const later = (op: QueuedOp) => new Date(now.getTime() + retryDelayMs(op.attempts)).toISOString();
        for (const op of batch) {
          if (outcome.kind === 'server') await this.move(op, 'failed', { retryAfter: later(op), message: outcome.message ?? OUTBOX_WORDS.retrying });
          else {
            delete op.retryAfter;
            await this.move(op, 'saved-locally', { ...(outcome.kind === 'network' ? { retryAfter: later(op) } : {}), message: OUTBOX_WORDS.dropped });
          }
        }
        return finish(outcome.kind);
      }

      const byId = new Map(outcome.results.map((r) => [r.opId, r]));
      for (const op of batch) {
        const r = byId.get(op.opId);
        if (!r) {
          await this.move(op, 'failed', { retryAfter: new Date(now.getTime() + retryDelayMs(op.attempts)).toISOString(), message: OUTBOX_WORDS.retrying });
        } else if (r.state === 'delivered') {
          await this.move(op, 'delivered');
          await this.store.delete('outbox', op.opId);
          summary.delivered++;
        } else {
          // A refusal will not change by retrying on its own: the person sees why and decides (fix, try again or discard).
          await this.move(op, 'needs-attention', { ...(r.code ? { code: r.code } : {}), ...(r.message ? { message: r.message } : {}) });
        }
      }
    }
  }

  /**
   * Signing out on a shared phone: keep this person's waiting work locked away. With a sealer, only the
   * id, owner, size and the sealed change stay readable on the phone.
   */
  async lockAll(sealer?: Sealer): Promise<number> {
    const mine = await this.mine();
    for (const op of mine) {
      if (op.locked) continue;
      const kept: QueuedOp = sealer
        ? ({ opId: op.opId, ownerId: op.ownerId, bytes: op.bytes, locked: true, sealed: await sealer.seal(JSON.stringify(op)) } as QueuedOp)
        : { ...op, locked: true };
      await this.store.put('outbox', op.opId, kept);
    }
    return mine.length;
  }

  /** On the owner's next sign-in. Work that cannot be opened (wrong or missing key) stays locked, never lost. */
  async unlockAll(sealer?: Sealer): Promise<number> {
    let n = 0;
    for (const op of (await this.mine()).filter((o) => o.locked)) {
      let back: QueuedOp | null = null;
      if (op.sealed) {
        const plain = sealer ? await sealer.open(op.sealed) : null;
        back = plain ? (JSON.parse(plain) as QueuedOp) : null;
        if (back && (back.opId !== op.opId || back.ownerId !== op.ownerId)) back = null;
      } else {
        back = op;
      }
      if (!back) continue;
      const { locked: _l, sealed: _s, ...rest } = back;
      await this.store.put('outbox', op.opId, rest);
      n++;
    }
    return n;
  }

  async discardAll(): Promise<number> {
    const mine = await this.mine();
    for (const op of mine) await this.store.delete('outbox', op.opId);
    return mine.length;
  }
}

/** Sends a batch to the YuhShi API (`POST /v1/ops`), turning every way it can fail into plain outcomes. */
export function httpSender(opts: { base: string; fetch?: typeof fetch; token?: () => string | null }): Sender {
  return async (ops) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json', 'yuhshi-request': '1' };
    const token = opts.token?.();
    if (token) headers.authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await (opts.fetch ?? fetch)(`${opts.base}/v1/ops`, { method: 'POST', headers, body: JSON.stringify({ ops }), credentials: 'same-origin' });
    } catch {
      return { ok: false, kind: 'network' };
    }
    if (res.status === 401) return { ok: false, kind: 'signed-out' };
    let body: { results?: OpResult[]; message?: string; retryable?: boolean } = {};
    try {
      body = await res.json();
    } catch {
      // Handled below by the status code.
    }
    if (!res.ok || !Array.isArray(body.results)) {
      return { ok: false, kind: 'server', retryable: body.retryable ?? res.status >= 500, ...(body.message ? { message: body.message } : {}) };
    }
    return { ok: true, results: body.results };
  };
}



import { budgetFor, DAY_MS, DRAFT_DAYS } from './budgets';
import { sizeOf, type LocalStore } from './store';

export interface Draft {
  id: string;
  ownerId: string;
  /** What it is a draft of, e.g. a message, a listing, a recording (Navigation Framework: Back never loses work). */
  kind: string;
  body: Record<string, unknown>;
  updatedAt: string;
  bytes: number;
}

export const DRAFT_WORDS = {
  full: "Your phone's space for drafts is full. Send or remove a draft, then try again.",
} as const;

/**
 * Drafts (yuhshi.db:drafts, W2): unfinished messages, listings and recordings are kept as people type,
 * so Back, a closed app or a dead battery never loses work. Kept 30 days, or until sent.
 */
export class Drafts {
  constructor(
    private store: LocalStore,
    private opts: { ownerId: string; lite: boolean; now?: () => Date },
  ) {}

  private now() {
    return (this.opts.now ?? (() => new Date()))();
  }

  private async mine(): Promise<Draft[]> {
    return (await this.store.all<Draft>('drafts')).map((r) => r.value).filter((d) => d.ownerId === this.opts.ownerId);
  }

  async save(id: string, kind: string, body: Record<string, unknown>): Promise<{ ok: true } | { ok: false; reason: 'storage-full'; message: string }> {
    const draft: Draft = { id, ownerId: this.opts.ownerId, kind, body, updatedAt: this.now().toISOString(), bytes: 0 };
    draft.bytes = sizeOf(draft) + 32;
    const others = (await this.store.all<Draft>('drafts')).filter((r) => r.key !== id).reduce((n, r) => n + r.value.bytes, 0);
    if (others + draft.bytes > budgetFor('yuhshi.db:drafts', this.opts.lite)) return { ok: false, reason: 'storage-full', message: DRAFT_WORDS.full };
    await this.store.put('drafts', id, draft);
    return { ok: true };
  }

  async get(id: string): Promise<Draft | undefined> {
    const d = await this.store.get<Draft>('drafts', id);
    return d && d.ownerId === this.opts.ownerId ? d : undefined;
  }

  async list(kind?: string): Promise<Draft[]> {
    return (await this.mine()).filter((d) => !kind || d.kind === kind).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  /** Sent or removed by the person. */
  async remove(id: string) {
    if (await this.get(id)) await this.store.delete('drafts', id);
  }

  /** Drafts untouched for 30 days are removed (storage register: keeps for 30 days). */
  async sweep(): Promise<number> {
    const cutoff = this.now().getTime() - DRAFT_DAYS * DAY_MS;
    let n = 0;
    for (const { key, value } of await this.store.all<Draft>('drafts')) {
      if (new Date(value.updatedAt).getTime() < cutoff) {
        await this.store.delete('drafts', key);
        n++;
      }
    }
    return n;
  }

  async clearMine(): Promise<number> {
    const mine = await this.mine();
    for (const d of mine) await this.store.delete('drafts', d.id);
    return mine.length;
  }
}

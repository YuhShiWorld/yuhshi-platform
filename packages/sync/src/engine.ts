import { Drafts } from './drafts';
import { MediaCache, type MediaFiles } from './media';
import { Outbox } from './outbox';
import type { LocalStore } from './store';
import type { Sealer } from './seal';

export type WaitingChoice = 'send-first' | 'keep-locked' | 'discard';
export type DraftChoice = 'keep' | 'clear';

export interface SignOutCheck {
  /** Changes not yet sent to YuhShi. */
  waiting: number;
  drafts: number;
  /** Plain words for the sign-out screen. */
  message: string | null;
}

/**
 * One person's offline engine on this device. Signing out on a shared phone never throws away work
 * silently (L15): the person sees what is waiting and chooses to send it first, keep it locked for
 * their next sign-in, or discard it.
 */
export class SyncEngine {
  readonly outbox: Outbox;
  readonly drafts: Drafts;
  readonly media: MediaCache;

  constructor(
    private store: LocalStore,
    files: MediaFiles,
    readonly opts: { ownerId: string; lite: boolean; now?: () => Date },
  ) {
    this.outbox = new Outbox(store, opts);
    this.drafts = new Drafts(store, opts);
    this.media = new MediaCache(store, files, opts);
  }

  /** On sign-in: bring back work this person kept locked, and tidy what has expired. */
  async start(sealer?: Sealer): Promise<{ resumed: number; draftsExpired: number; mediaExpired: number }> {
    return { resumed: await this.outbox.unlockAll(sealer), draftsExpired: await this.drafts.sweep(), mediaExpired: await this.media.sweep() };
  }

  async checkSignOut(): Promise<SignOutCheck> {
    const waiting = (await this.outbox.list()).length;
    const drafts = (await this.drafts.list()).length;
    const parts = [];
    if (waiting) parts.push(`${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not been sent yet`);
    if (drafts) parts.push(`${drafts} unfinished ${drafts === 1 ? 'draft' : 'drafts'}`);
    return { waiting, drafts, message: parts.length ? `${parts.join(' and ')}. Choose what happens to them before you sign out.` : null };
  }

  /**
   * Clears this person's data from the phone. Waiting work and drafts follow the person's choices; with
   * nothing chosen, signing out stops rather than discarding anything.
   */
  async signOut(choice: { waiting?: WaitingChoice; drafts?: DraftChoice }, sealer?: Sealer): Promise<{ ok: true } | { ok: false; reason: 'choose' | 'still-waiting'; message: string }> {
    const check = await this.checkSignOut();
    if ((check.waiting && !choice.waiting) || (check.drafts && !choice.drafts)) {
      return { ok: false, reason: 'choose', message: check.message ?? '' };
    }
    if (check.waiting && choice.waiting === 'send-first') {
      return { ok: false, reason: 'still-waiting', message: 'Some changes have not been sent yet. Connect and wait, or choose to keep them locked for next time.' };
    }
    if (choice.waiting === 'keep-locked') await this.outbox.lockAll(sealer);
    if (choice.waiting === 'discard') await this.outbox.discardAll();
    if (choice.drafts === 'clear') await this.drafts.clearMine();
    await this.media.clearMine(choice.waiting === 'keep-locked');
    for (const { key } of await this.store.all('data')) if (key.startsWith(`${this.opts.ownerId}:`)) await this.store.delete('data', key);
    return { ok: true };
  }
}

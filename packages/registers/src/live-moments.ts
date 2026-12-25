// Asking the room and watch parties (registers/live-moments.v1.json; Master Blueprint L23, "Interactive lives").
import register from '../../../registers/live-moments.v1.json';

export const liveMoments = register;
export type AskKind = 'poll' | 'question' | 'word' | 'game';
export type MomentRoom = 'pub' | 'event' | 'space' | 'class' | 'explore';
/** How a poll went, in words only: one answer ahead, or none; or a game's right answer, once the host shows it. */
export type Outcome = { kind: 'most'; option: number } | { kind: 'split' } | { kind: 'answer'; option: number };

/** The outcome of a poll, or null while too few have answered to say anything. `picks` are the chosen options. */
export function outcomeOf(picks: readonly number[], options: number): Outcome | null {
  if (picks.length < register.outcomeFrom) return null;
  const votes = Array.from({ length: options }, (_, i) => picks.filter((p) => p === i).length);
  const best = Math.max(...votes);
  const ahead = votes.flatMap((v, i) => (v === best ? [i] : []));
  return ahead.length === 1 ? { kind: 'most', option: ahead[0]! } : { kind: 'split' };
}

/** Where a watch party's video is now: it moves on by the server's clock while it plays, and stops at its end. */
export function partyAt(p: { playing: boolean; at: number; since: number }, now: number, seconds?: number | null): number {
  const t = p.playing ? p.at + Math.max(0, now - p.since) / 1000 : p.at;
  return Math.max(0, seconds ? Math.min(t, seconds) : t);
}

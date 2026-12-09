// Editing and change rules (owner, 2026-12-09; registers/edits.v1.json). One place for the windows and rhythms, used
// by the server (which decides) and the app (which shows the countdown and the next allowed date).
import editsRegister from '../../../registers/edits.v1.json';

export const edits = editsRegister;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const t = (d: Date | string | number) => new Date(d).getTime();

/**
 * Whether words sent at `sentAt` may still be edited at `at` (the device's time of the edit, accepted only if it
 * reaches YuhShi within the offline grace), and how many edits are left.
 */
export function canEditWords(o: { sentAt: Date | string; editedAt: Date | string; receivedAt?: Date | string; edits: number }): { ok: true; left: number } | { ok: false; reason: 'window' | 'limit' | 'late' } {
  const w = edits.words;
  if (o.edits >= w.maxEdits) return { ok: false, reason: 'limit' };
  const editedAt = t(o.editedAt);
  const received = o.receivedAt === undefined ? editedAt : t(o.receivedAt);
  // A device clock may claim an earlier time: only within the offline grace, never before the words were sent.
  if (received - editedAt > w.offlineGraceHours * HOUR || editedAt < t(o.sentAt) - MIN) return { ok: false, reason: 'late' };
  if (editedAt - t(o.sentAt) > w.editMinutes * MIN) return { ok: false, reason: 'window' };
  return { ok: true, left: w.maxEdits - o.edits - 1 };
}

/** Seconds left to edit (for the countdown), 0 when the window has closed. */
export function editSecondsLeft(sentAt: Date | string, now: Date | string | number): number {
  return Math.max(0, Math.ceil((t(sentAt) + edits.words.editMinutes * MIN - t(now)) / 1000));
}

/** The Edited label shows only when an edit landed after someone else had seen the words (improvement 2). */
export function showsEdited(o: { editedAt: Date | string | null; firstSeenAt: Date | string | null }): boolean {
  return !!o.editedAt && !!o.firstSeenAt && t(o.firstSeenAt) < t(o.editedAt);
}

/** Delete for everyone: messages only, within 24 hours. */
export function canDeleteForEveryone(place: string, sentAt: Date | string, now: Date | string | number): boolean {
  return (edits.deleting.forEveryonePlaces as readonly string[]).includes(place) && t(now) - t(sentAt) <= edits.deleting.forEveryoneHours * HOUR;
}

/** The next day a rhythm allows a change (display name 7 days, country 90, username 30), or null when it is now. */
export function nextChange(lastChangedAt: Date | string | null, everyDays: number, now: Date | string | number): Date | null {
  if (!lastChangedAt) return null;
  const next = t(lastChangedAt) + everyDays * DAY;
  return next > t(now) ? new Date(next) : null;
}

/** "Changed name recently" / "Changed username recently": shown for the rule's days after a change. */
export function changedRecently(lastChangedAt: Date | string | null, days: number, now: Date | string | number): boolean {
  return !!lastChangedAt && t(now) - t(lastChangedAt) < days * DAY;
}

/**
 * A username change: once every 30 days; new members get one free change in their first 7 days that doesn't start
 * the wait; a change can be undone within 24 hours, back to the held old name (improvement 9).
 */
export function usernameChange(o: { joinedAt: Date | string; changedAt: Date | string | null; freeUsed: boolean; now: Date | string | number }): { ok: true; free: boolean } | { ok: false; next: Date } {
  const n = edits.names;
  const free = !o.freeUsed && t(o.now) - t(o.joinedAt) < n.newMemberFreeUsernameDays * DAY;
  if (free) return { ok: true, free: true };
  const next = nextChange(o.changedAt, n.usernameEveryDays, o.now);
  return next ? { ok: false, next } : { ok: true, free: false };
}

export function canUndoUsername(changedAt: Date | string | null, now: Date | string | number): boolean {
  return !!changedAt && t(now) - t(changedAt) <= edits.names.usernameUndoHours * HOUR;
}

/** Earlier versions are kept 30 days for safety review (and for the creator's restore), then deleted. */
export function versionExpired(savedAt: Date | string, now: Date | string | number): boolean {
  return t(now) - t(savedAt) > edits.versions.keepDays * DAY;
}

/**
 * A YuhShi exchange turn (owner, 2026-12-09): words and captions can be edited until the other person opens it,
 * within 15 minutes and 5 edits; the photo, voice note or video itself never changes. Once opened it stays as sent.
 */
export function canEditTurn(o: { sentAt: Date | string; openedAt: Date | string | null; edits: number; at: Date | string | number }): { ok: true; left: number } | { ok: false; reason: 'opened' | 'window' | 'limit' } {
  const r = edits.turns;
  if (o.openedAt) return { ok: false, reason: 'opened' };
  if (o.edits >= r.maxEdits) return { ok: false, reason: 'limit' };
  if (t(o.at) - t(o.sentAt) > r.editMinutes * MIN) return { ok: false, reason: 'window' };
  return { ok: true, left: r.maxEdits - o.edits - 1 };
}

/** Remove a turn for everyone: within 24 hours, never once reported or in a finished exchange. */
export function canRemoveTurn(o: { sentAt: Date | string; at: Date | string | number; reported: boolean; finished: boolean }): { ok: true } | { ok: false; reason: 'late' | 'reported' | 'finished' } {
  if (o.reported) return { ok: false, reason: 'reported' };
  if (o.finished) return { ok: false, reason: 'finished' };
  if (t(o.at) - t(o.sentAt) > edits.turns.removeForEveryoneHours * HOUR) return { ok: false, reason: 'late' };
  return { ok: true };
}

/** Rule "edits" (owner, 2026-12-09): windows, limits, labels and rhythms for editing and changing. */
import { describe, expect, it } from 'vitest';
import { canDeleteForEveryone, canEditWords, canUndoUsername, changedRecently, editSecondsLeft, edits, nextChange, showsEdited, usernameChange, versionExpired } from '../src/edits';

const at = (m: number) => new Date(Date.UTC(2026, 11, 9, 10, 0) + m * 60_000);

describe('edits', () => {
  it('keeps the approved numbers', () => {
    expect(edits.words.editMinutes).toBe(15);
    expect(edits.words.maxEdits).toBe(5);
    expect(edits.words.undoSendSeconds).toBe(5);
    expect(edits.deleting.forEveryoneHours).toBe(24);
    expect(edits.names.displayNameEveryDays).toBe(7);
    expect(edits.country.everyDays).toBe(90);
    expect(edits.versions.keepDays).toBe(30);
    expect(edits.neverEdited).toContain('payments');
  });

  it('edits words for 15 minutes, at most 5 times, and an offline edit only within 24 hours', () => {
    expect(canEditWords({ sentAt: at(0), editedAt: at(14), edits: 0 })).toEqual({ ok: true, left: 4 });
    expect(canEditWords({ sentAt: at(0), editedAt: at(16), edits: 0 })).toEqual({ ok: false, reason: 'window' });
    expect(canEditWords({ sentAt: at(0), editedAt: at(1), edits: 5 })).toEqual({ ok: false, reason: 'limit' });
    expect(canEditWords({ sentAt: at(0), editedAt: at(10), receivedAt: at(60 * 20), edits: 0 })).toEqual({ ok: true, left: 4 });
    expect(canEditWords({ sentAt: at(0), editedAt: at(10), receivedAt: at(60 * 25), edits: 0 })).toEqual({ ok: false, reason: 'late' });
    expect(editSecondsLeft(at(0), at(14))).toBe(60);
    expect(editSecondsLeft(at(0), at(20))).toBe(0);
  });

  it('shows Edited only when someone had seen the words before the edit', () => {
    expect(showsEdited({ editedAt: at(5), firstSeenAt: null })).toBe(false);
    expect(showsEdited({ editedAt: at(5), firstSeenAt: at(6) })).toBe(false);
    expect(showsEdited({ editedAt: at(5), firstSeenAt: at(3) })).toBe(true);
  });

  it('deletes for everyone in messages within 24 hours only', () => {
    expect(canDeleteForEveryone('yuhchat', at(0), at(60 * 23))).toBe(true);
    expect(canDeleteForEveryone('yuhchat', at(0), at(60 * 25))).toBe(false);
    expect(canDeleteForEveryone('comments', at(0), at(1))).toBe(false);
  });

  it('keeps rhythms: next change dates, Changed recently, the new member free username change and the 24-hour undo', () => {
    expect(nextChange(at(0), 7, at(60))).toEqual(new Date(at(0).getTime() + 7 * 86_400_000));
    expect(nextChange(at(0), 7, at(60 * 24 * 8))).toBeNull();
    expect(changedRecently(at(0), 7, at(60 * 24 * 6))).toBe(true);
    expect(usernameChange({ joinedAt: at(0), changedAt: null, freeUsed: false, now: at(60) })).toEqual({ ok: true, free: true });
    expect(usernameChange({ joinedAt: at(0), changedAt: at(60), freeUsed: true, now: at(120) })).toMatchObject({ ok: false });
    expect(usernameChange({ joinedAt: at(0), changedAt: at(0), freeUsed: true, now: at(60 * 24 * 31) })).toEqual({ ok: true, free: false });
    expect(canUndoUsername(at(0), at(60 * 23))).toBe(true);
    expect(canUndoUsername(at(0), at(60 * 25))).toBe(false);
    expect(versionExpired(at(0), at(60 * 24 * 31))).toBe(true);
  });
});

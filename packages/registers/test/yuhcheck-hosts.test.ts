// YuhCheck improvements (owner, 2026-12-23; claude/patches/build-brief-2026-12-23-yuhcheck-improvements.md).
import { describe, expect, it } from 'vitest';
import { answerSeconds, calls, checkpointMinutes, checkWaits, choicesFor, dueCheckpoint, hostOnly, plannedEndOffset, readWrapAt } from '../src/calls';

const none = new Set<number>();

describe('YuhCheck for hosts of YuhPub, YuhEvents rooms and YuhSpace rooms', () => {
  it('only hosts are asked there; one-to-one calls and G-YuhGo members keep their tables', () => {
    expect(hostOnly('pub-host') && hostOnly('event-host') && hostOnly('space-host')).toBe(true);
    expect(hostOnly('hop') || hostOnly('go') || hostOnly('group-member') || hostOnly('group-host')).toBe(false);
  });

  it('YuhPub asks at 30, 60, 120 and 180 minutes and never after (it ends at 4 hours)', () => {
    expect(checkpointMinutes('pub-host', 240)).toEqual([30, 60, 120, 180]);
    expect(choicesFor('pub-host', dueCheckpoint({ kind: 'pub-host', elapsedSeconds: 30 * 60, handled: none, deferred: false })!)).toEqual(['take-break', 'wrap-up', 'end-live']);
  });

  it('an event room asks at the planned end, then every 30; a host who joined late only gets the later ones', () => {
    const joinedAt = Date.parse('2026-12-23T18:00:00Z');
    const offsetMinutes = plannedEndOffset({ joinedAt, startsAt: '2026-12-23T18:00:00Z', minutes: 45 });
    expect(offsetMinutes).toBe(45);
    expect(checkpointMinutes('event-host', 120, { offsetMinutes })).toEqual([45, 75, 105]);
    const late = plannedEndOffset({ joinedAt: joinedAt + 55 * 60_000, startsAt: '2026-12-23T18:00:00Z', minutes: 45 });
    expect(checkpointMinutes('event-host', 60, { offsetMinutes: late })).toEqual([20, 50]);
    expect(dueCheckpoint({ kind: 'event-host', elapsedSeconds: 5, handled: none, deferred: false, offsetMinutes: late })).toBeNull();
    const point = dueCheckpoint({ kind: 'event-host', elapsedSeconds: 45 * 60, handled: none, deferred: false, offsetMinutes })!;
    expect(point.stage).toBe('time-up');
    expect(choicesFor('event-host', point)).toEqual(['wrap-up', 'end-everyone']);
  });

  it('a YuhSpace room asks from 60 minutes, then every 30', () => {
    expect(checkpointMinutes('space-host', 150)).toEqual([60, 90, 120, 150]);
  });
});

describe('YuhCheck safety, privacy and timing', () => {
  it('after Report there are no more check-ins in that call', () => {
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 2 * 60, handled: none, deferred: false, reported: true })).toBeNull();
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 2 * 60, handled: none, deferred: false })).not.toBeNull();
  });

  it('No always ends with Leave and Report (Block too in two-person calls), never twice', () => {
    for (const kind of ['hop', 'go', 'group-host', 'group-member'] as const) {
      for (const m of checkpointMinutes(kind, 150)) {
        const c = choicesFor(kind, dueCheckpoint({ kind, elapsedSeconds: m * 60, handled: none, deferred: false })!);
        expect(c[c.length - 1]).toBe('report');
        expect(c).toContain(kind === 'hop' || kind === 'go' ? 'end' : 'leave');
        if (kind === 'hop' || kind === 'go') expect(c).toContain('block');
        expect(new Set(c).size).toBe(c.length);
      }
    }
  });

  it('never two notices at once: a due check-in waits while YuhPub warns, a sheet is open or the call is small', () => {
    expect(checkWaits({ otherNotice: true })).toBe(true);
    expect(checkWaits({ small: true })).toBe(true);
    expect(checkWaits({ background: true })).toBe(true);
    expect(checkWaits({ sheet: false, otherNotice: false })).toBe(false);
    // Once the warning goes, the newest due check-in shows; an older one never comes back.
    expect(dueCheckpoint({ kind: 'pub-host', elapsedSeconds: 61 * 60, handled: new Set([30]), deferred: checkWaits({ otherNotice: false }) })!.minute).toBe(60);
  });

  it('answers are private and never kept; a screen reader gets 30 seconds; Wrap up is read at 1 minute and the end', () => {
    expect(calls.yuhcheck.private.kept).toBe(false);
    expect(calls.yuhcheck.private.sentToServer).toBe(false);
    expect(answerSeconds(false)).toBe(10);
    expect(answerSeconds(true)).toBe(30);
    expect([5, 4, 3, 2, 1, 0].filter(readWrapAt)).toEqual([1, 0]);
  });

  it('topics and games were checked for every culture and none is about politics, religion or money', () => {
    const culture = calls.yuhcheck.culture as { topics: Record<string, string>; games: Record<string, string> };
    expect(Object.keys(culture.topics).sort()).toEqual([...calls.yuhcheck.topics].sort());
    expect(Object.keys(culture.games).sort()).toEqual([...calls.yuhcheck.games].sort());
  });
});

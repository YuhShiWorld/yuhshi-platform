import { describe, expect, it } from 'vitest';
import { calls, checkpointAt, checkpointMinutes, choicesFor, dueCheckpoint, nextCard, videoSecondsLeft } from '../src/calls';

describe('YuhCheck (MVP2 6.6, owner 2026-12-16)', () => {
  it('runs at MVP2 times in one-to-one calls: 2, 7, 15, 30, 60 minutes, then every 30', () => {
    expect(checkpointMinutes('hop', 200)).toEqual([2, 7, 15, 30, 60, 90, 120, 150, 180]);
    expect(checkpointAt('go', 2)?.stage).toBe('warming-up');
    expect(checkpointAt('go', 60)?.stage).toBe('marathon');
    expect(checkpointAt('go', 90)?.stage).toBe('still-rolling');
    expect(checkpointAt('go', 75)).toBeNull();
  });

  it('runs at MVP2 times in G-YuhGo, the host and each member on their own', () => {
    expect(checkpointMinutes('group-host', 120)).toEqual([5, 60, 90, 120]);
    expect(checkpointMinutes('group-member', 120)).toEqual([15, 30]);
  });

  it('never stacks: only the newest due checkpoint shows, and none while something important is happening', () => {
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 100, handled: new Set(), deferred: false })).toBeNull();
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 125, handled: new Set(), deferred: false })?.minute).toBe(2);
    // Waited through a sheet from 2 to past 7 minutes: only the 7-minute one shows.
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 7 * 60 + 30, handled: new Set(), deferred: false })?.minute).toBe(7);
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 7 * 60 + 30, handled: new Set([7]), deferred: false })).toBeNull();
    expect(dueCheckpoint({ kind: 'go', elapsedSeconds: 7 * 60 + 30, handled: new Set(), deferred: true })).toBeNull();
  });

  it('YuhHop keeps Next; in YuhGo Next becomes Keep going; unbuilt choices stay hidden', () => {
    const two = checkpointAt('hop', 2)!;
    expect(choicesFor('hop', two)).toEqual(['next', 'change-topic', 'take-break', 'end', 'block', 'report']);
    expect(choicesFor('go', two)).toEqual(['keep-going', 'change-topic', 'take-break', 'end', 'block', 'report']);
    const thirty = checkpointAt('go', 30)!;
    expect(choicesFor('go', thirty)).toEqual(['keep-going', 'take-break', 'end', 'block', 'report']);
    expect(choicesFor('go', thirty, new Set(['yuhdrop-end']))).toEqual(['keep-going', 'yuhdrop-end', 'take-break', 'end', 'block', 'report']);
    expect(choicesFor('go', checkpointAt('go', 90)!)).toEqual(['wrap-up', 'end', 'block', 'report']);
  });

  it('offers Wrap Up in 5 Minutes at 60 minutes and every 30 after (owner, 2026-12-16), never earlier', () => {
    for (const m of [60, 90, 120]) expect(choicesFor('go', checkpointAt('go', m)!)[0]).toBe('wrap-up');
    for (const m of [2, 7, 15, 30]) expect(choicesFor('go', checkpointAt('go', m)!)).not.toContain('wrap-up');
    expect(checkpointAt('group-host', 60)!.no[0]).toBe('wrap-up');
    expect(calls.yuhcheck.wrapUp.minutes).toBe(5);
  });

  it('is quiet and short: no sound, 10 seconds to answer', () => {
    expect(calls.yuhcheck.sound).toBe(false);
    expect(calls.yuhcheck.answerSeconds).toBe(10);
  });

  it('gives a different topic or game each time', () => {
    const t = calls.yuhcheck.topics;
    for (let i = 0; i < 20; i++) expect(nextCard(t, t[0]!)).not.toBe(t[0]);
  });
});

describe('YuhGo (owner 2026-12-08, MVP2)', () => {
  it('rings only between people who Keep up with each other, never with gifts', () => {
    expect(calls.yuhgo.mutualKeepUpOnly).toBe(true);
    expect(calls.yuhgo.gifts).toBe(false);
  });

  it('gives Free 60 minutes of video a day and Plus and above unlimited; sound never runs out', () => {
    expect(videoSecondsLeft({ paid: false, usedSecondsToday: 0 })).toBe(3600);
    expect(videoSecondsLeft({ paid: false, usedSecondsToday: 4000 })).toBe(0);
    expect(videoSecondsLeft({ paid: true, usedSecondsToday: 99999 })).toBeNull();
  });
});

describe('G-YuhGo (owner 2026-12-16: "Own LiveKit server (Recommended)")', () => {
  it('has room for 10 people, rings for 30 seconds, carries every picture through YuhShi\'s own group server', () => {
    expect(calls.gyuhgo.maxPeople).toBe(10);
    expect(calls.gyuhgo.ringSeconds).toBe(30);
    expect(calls.gyuhgo.server.url).toBe('wss://rooms.yuhshi.com');
    expect(calls.gyuhgo.server.software).toContain('Apache-2.0');
    expect(calls.gyuhgo.layouts).toEqual(['grid', 'overlay']);
    expect(calls.gyuhgo.gifts).toBe(false);
  });

  it('gives the host and each member their own check-ins; members never get a second Leave', () => {
    expect(choicesFor('group-host', checkpointAt('group-host', 5)!)).toEqual(['change-topic', 'start-game', 'end-room', 'leave', 'report']);
    expect(choicesFor('group-host', checkpointAt('group-host', 90)!)).toEqual(['wrap-up', 'end-room', 'pass-host-leave', 'leave', 'report']);
    expect(choicesFor('group-member', checkpointAt('group-member', 15)!)).toEqual(['mute-stay', 'change-topic', 'leave', 'report']);
    expect(choicesFor('group-member', checkpointAt('group-member', 30)!)).toEqual(['take-break', 'leave', 'report']);
    expect(checkpointAt('group-member', 60)).toBeNull();
  });
});

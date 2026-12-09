/**
 * ＋ Create as a camera (owner, 2026-12-09): mode order and memory, lengths, what a length becomes when posted,
 * the record ring, low space and the desktop keys.
 */
import { describe, expect, it } from 'vitest';
import { clock, cycle, keyAction, lengthFor, lowSpace, makes, MODES, postsNow, promptAt, PROMPTS, ringFraction, secondsOfSpace, startMode, stepMode } from '../src/create/camera/logic';

describe('the camera', () => {
  it('shows Glint · Yarn · YuhShi · Live · Lesson, opens on YuhShi the first time and then on the last mode', () => {
    expect(MODES.map((m) => m.label)).toEqual(['Glint', 'Yarn', 'YuhShi', 'YuhPub', 'Lesson']);
    expect(startMode(undefined)).toBe('yuhshi');
    expect(startMode('go')).toBe('yuhshi');
    expect(startMode('yarns')).toBe('yarns');
    expect(stepMode('yuhshi', 1)).toBe('live');
    expect(stepMode('glints', -1)).toBe('glints');
    expect(stepMode('lessons', 1)).toBe('lessons');
  });

  it('remembers each mode’s own length and cycles the rail’s choices', () => {
    expect(lengthFor('glints', undefined)).toBe(90);
    expect(lengthFor('yarns', { yarns: 15 })).toBe(15);
    expect(lengthFor('yarns', { yarns: 180 })).toBe(60);
    expect(cycle([0, 3, 10], 10)).toBe(0);
    expect(cycle([1, 2, 0.5], 1)).toBe(2);
  });

  it('says what a length becomes in each format, honestly', () => {
    expect(makes('glints', 3, false)).toEqual({ kind: 'too-short', min: 5 });
    expect(makes('glints', 105, false)).toEqual({ kind: 'one' });
    expect(makes('glints', 150, false)).toEqual({ kind: 'bits', n: 2 });
    expect(makes('glints', 200, false)).toEqual({ kind: 'too-long', max: 180 });
    expect(makes('yarns', 70, false)).toEqual({ kind: 'one' });
    expect(makes('yarns', 200, false)).toEqual({ kind: 'story', n: 4 });
    expect(makes('yarns', 400, false)).toEqual({ kind: 'too-long', max: 300 });
    expect(makes('lessons', 400, false)).toEqual({ kind: 'teachers' });
    expect(makes('lessons', 540, true)).toEqual({ kind: 'lesson' });
    expect(makes('lessons', 720, true)).toEqual({ kind: 'steps', n: 2, course: false });
    expect(makes('lessons', 1000, true)).toEqual({ kind: 'steps', n: 3, course: false });
    expect(postsNow(makes('glints', 150, false))).toBe(true);
    expect(postsNow(makes('yarns', 200, false))).toBe(false);
  });

  it('fills the ring as the length is used, and warns when less than 2 minutes of space are left', () => {
    expect(ringFraction(45, 90)).toBe(0.5);
    expect(ringFraction(120, 90)).toBe(1);
    expect(clock(65)).toBe('1:05');
    expect(secondsOfSpace(null, 500_000)).toBeNull();
    expect(lowSpace(secondsOfSpace(50_000_000, 500_000))).toBe(true);
    expect(lowSpace(secondsOfSpace(500_000_000, 500_000))).toBe(false);
  });

  it('takes the desktop keys, the arrows following the reading direction', () => {
    expect(keyAction(' ', false)).toEqual({ do: 'record' });
    expect(keyAction('u', false)).toEqual({ do: 'upload' });
    expect(keyAction('3', false)).toEqual({ do: 'mode', mode: 'yuhshi' });
    expect(keyAction('ArrowRight', false)).toEqual({ do: 'step', by: 1 });
    expect(keyAction('ArrowRight', true)).toEqual({ do: 'step', by: -1 });
    expect(keyAction('Escape', true)).toEqual({ do: 'close' });
    expect(keyAction('x', false)).toBeNull();
  });

  it('moves through every idea prompt in turn', () => {
    expect(new Set(PROMPTS.map((_, i) => promptAt(i, 3))).size).toBe(PROMPTS.length);
  });
});

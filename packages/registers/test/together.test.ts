/** What the copies of a mini app share when it is shown to everyone in a G-YuhGo (registers/store.v1.json together). */
import { describe, expect, it, vi } from 'vitest';
import { lookMessage, readWire, Shared, together as T, twoCopies, type ToApp } from '../src/together';

/** A call of n people: every message reaches everyone else at once, with the seat the call itself knows it came from. */
function call(n: number) {
  const seats = Array.from({ length: n }, (_, i) => i + 1);
  let now = 1_000_000;
  const all: { shared: Shared; heard: ToApp[]; on: boolean }[] = [];
  const add = (seat: number, seen = seats) => {
    const me = { heard: [] as ToApp[], on: true, shared: null as unknown as Shared };
    me.shared = new Shared({ id: 'shn_1', seat, seats: seen, now: () => now, send: (raw) => all.forEach((x) => x !== me && x.on && x.shared.hear(raw, seat)) });
    me.shared.listen((m) => me.heard.push(m));
    all.push(me);
    return me;
  };
  seats.forEach((s) => add(s));
  const state = (x: { heard: ToApp[] }) => ([...x.heard].reverse().find((m) => 'state' in m) as { state: Record<string, unknown> }).state;
  return { all, add, state, wait: (ms: number) => (now += ms) };
}

describe('a mini app shown to everyone', () => {
  it('shares a value with every copy, tells seats and never a name or an id', () => {
    const c = call(3);
    expect(c.all[0]!.heard[0]).toEqual({ you: 1, seats: [1, 2, 3], state: {} });
    expect(c.all[0]!.shared.fromApp({ set: ['card', { n: 2 }] })).toEqual({ ok: true, value: true });
    for (const x of c.all) expect(c.state(x)).toEqual({ card: { n: 2 } });
    c.all[1]!.shared.fromApp({ set: ['card', null] });
    for (const x of c.all) expect(c.state(x)).toEqual({});
    c.all[2]!.shared.fromApp({ say: 'hop' });
    expect(c.all[0]!.heard.at(-1)).toEqual({ said: 'hop', from: 3 });
    expect(c.all[2]!.heard.some((m) => 'said' in m)).toBe(false);
  });
  it('ends the same on every phone when two people change one thing at the same moment', () => {
    const c = call(2);
    const [a, b] = c.all as [(typeof c.all)[0], (typeof c.all)[0]];
    a.on = b.on = false;
    const out: string[] = [];
    const A = new Shared({ id: 's', seat: 1, seats: [1, 2], send: (r) => out.push(r) });
    const B = new Shared({ id: 's', seat: 2, seats: [1, 2], send: (r) => out.push(r) });
    let la: ToApp | null = null, lb: ToApp | null = null;
    A.listen((m) => (la = m));
    B.listen((m) => (lb = m));
    A.fromApp({ set: ['x', 'from 1'] });
    B.fromApp({ set: ['x', 'from 2'] });
    A.hear(out[1], 2);
    B.hear(out[0], 1);
    expect((la as unknown as { state: object }).state).toEqual({ x: 'from 2' });
    expect((lb as unknown as { state: object }).state).toEqual({ x: 'from 2' });
  });
  it('gives someone who joins late everything as it is now, in small parts, once', () => {
    vi.useFakeTimers();
    const c = call(2);
    for (let i = 0; i < 8; i += 1) expect(c.all[0]!.shared.fromApp({ set: [`k${i}`, 'x'.repeat(3500)] }).ok).toBe(true);
    c.all.forEach((x) => x.shared.setSeats([1, 2, 3]));
    const late = c.add(3, [1, 2, 3]);
    late.shared.catchUp();
    expect(Object.keys(c.state(late))).toHaveLength(8);
    const n = late.heard.length;
    vi.advanceTimersByTime(3000);
    vi.useRealTimers();
    expect(late.heard.length).toBe(n);
  });
  it('hears nobody who has no seat, another app, itself or anything out of shape, and never lets one speak as another', () => {
    const c = call(2);
    const me = c.all[0]!;
    const set = (over: object = {}, e: unknown = ['x', 1, 1, 2]) => JSON.stringify({ v: 1, id: 'shn_1', k: 'set', e: [e], ...over });
    me.shared.hear(set(), 9);
    me.shared.hear(set({ id: 'shn_0' }), 2);
    me.shared.hear(set(), 1);
    for (const bad of [null, 5, '{', '[]', '{}', JSON.stringify({ v: 1, id: 'shn_1', k: 'x' }), set({ e: 4 }), set({}, 3), set({}, ['', 1, 1, 2]), set({}, ['x', 1, 1e300, 2]), set({}, ['x', 1, -1, 2]), set({}, ['x'.repeat(41), 1, 1, 2]), set({}, ['x', 'y'.repeat(5000), 1, 2])]) me.shared.hear(bad, 2);
    expect(c.state(me)).toEqual({});
    // Seat 2 writes as seat 99 to win every tie: it still counts as seat 2.
    me.shared.fromApp({ set: ['y', 'mine'] });
    me.shared.hear(set({}, ['y', 'theirs', 1, 99]), 2);
    expect(c.state(me)).toEqual({ y: 'theirs' });
    expect(readWire(lookMessage())).toMatchObject({ k: 'look' });
  });
  it('stops at its limits: size, how many, and how often, in and out', () => {
    const c = call(2);
    const me = c.all[0]!;
    expect(me.shared.fromApp({ set: ['x', 'y'.repeat(T.limits.valueMaxBytes)] })).toEqual({ ok: false, why: 'too-big' });
    expect(me.shared.fromApp({ say: 'y'.repeat(T.limits.sayMaxBytes) })).toEqual({ ok: false, why: 'too-big' });
    expect(me.shared.fromApp({ other: 1 })).toEqual({ ok: false, why: 'unknown' });
    expect(me.shared.fromApp(null)).toEqual({ ok: false, why: 'unknown' });
    c.wait(1001);
    for (let i = 0; i < T.limits.perSecond; i += 1) expect(me.shared.fromApp({ say: i }).ok).toBe(true);
    expect(me.shared.fromApp({ say: 1 })).toEqual({ ok: false, why: 'too-many' });
    c.wait(1001);
    let kept = 0;
    for (let i = 0; i < 80; i += 1) {
      c.wait(1001);
      if (me.shared.fromApp({ set: [`k${i}`, i] }).ok) kept += 1;
    }
    expect(kept).toBe(T.limits.keys);
    // What is taken away makes room again, for as long as the call lasts.
    for (let i = 0; i < 300; i += 1) {
      c.wait(1001);
      expect(me.shared.fromApp({ set: [i ? `n${i - 1}` : 'k0', null] }).ok).toBe(true);
      expect(me.shared.fromApp({ set: [`n${i}`, i] }).ok).toBe(true);
    }
    expect(Object.keys(c.state(c.all[1]!))).toHaveLength(T.limits.keys);
    const before = me.heard.length;
    for (let i = 0; i < 200; i += 1) me.shared.hear(JSON.stringify({ v: 1, id: 'shn_1', k: 'say', d: i }), 2);
    expect(me.heard.length - before).toBe(T.limits.heardPerSecond);
  });
  it('lets a developer and staff try it as two people', async () => {
    const [one, two] = twoCopies();
    let got: ToApp | null = null;
    two.listen((m) => (got = m));
    one.fromApp({ set: ['turn', 2] });
    await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual({ you: 2, seats: [1, 2], state: { turn: 2 } });
  });
});

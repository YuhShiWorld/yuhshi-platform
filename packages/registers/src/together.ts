/**
 * A mini app shown to everyone in a G-YuhGo (registers/store.v1.json together; owner approved, 2026-12-25): what the
 * copies of one app share. Each person's YuhShi keeps the shared values, not the app and not a server, so someone who
 * joins late gets them as they are now. The newest change of a value wins on every phone alike. Nothing here holds a
 * name or an id of a person: only seats.
 */
import register from '../../../registers/store.v1.json';

export const together = register.together;
const L = together.limits;
export type TogetherWay = 'no' | 'everyone' | 'owners';
export const isTogetherWay = (x: unknown): x is TogetherWay => typeof x === 'string' && together.ways.includes(x);

/** One value: what it is, when (a counter all copies push forward) and which seat set it. */
type Entry = [key: string, value: unknown, n: number, seat: number];
type Wire = { v: 1; id: string } & ({ k: 'set' | 'all'; e: Entry[] } | { k: 'say'; d: unknown } | { k: 'ask' } | { k: 'look' });
/** What the app is told: who is there and the shared values, or something another copy said. */
export type ToApp = { you: number; seats: number[]; state: Record<string, unknown> } | { said: unknown; from: number };
export type AppAnswer = { ok: true; value: unknown } | { ok: false; why: 'not-now' | 'too-many' | 'too-big' | 'unknown' };

const size = (x: unknown): number => {
  const s = JSON.stringify(x);
  return s === undefined ? 0 : new TextEncoder().encode(s).length;
};

/** "Something changed": the others ask the server again at once. It carries nothing, so nobody can pretend anything with it. */
export const lookMessage = (): string => JSON.stringify({ v: 1, id: '', k: 'look' } satisfies Wire);
export function readWire(raw: unknown): Wire | null {
  if (typeof raw !== 'string' || raw.length > L.chunkBytes * 2) return null;
  try {
    const m = JSON.parse(raw) as Wire;
    return m && m.v === 1 && typeof m.id === 'string' && ['set', 'all', 'say', 'ask', 'look'].includes(m.k) ? m : null;
  } catch {
    return null;
  }
}

export class Shared {
  private values = new Map<string, { value: unknown; n: number; seat: number }>();
  private clock = 0;
  private sent: number[] = [];
  private heard = new Map<number, number[]>();
  private seats: number[];
  private tell: ((m: ToApp) => void) | null = null;
  private answered = 0;

  constructor(private readonly o: { id: string; seat: number; seats: number[]; send: (raw: string) => void; now?: () => number }) {
    this.seats = [...o.seats].sort((a, b) => a - b);
  }
  private now = () => (this.o.now ?? Date.now)();
  private put(m: Record<string, unknown>) {
    this.o.send(JSON.stringify({ v: 1, id: this.o.id, ...m }));
  }
  private often(list: number[], max: number): boolean {
    const t = this.now();
    while (list.length && list[0]! <= t - 1000) list.shift();
    if (list.length >= max) return false;
    list.push(t);
    return true;
  }
  private snapshot(): ToApp {
    return { you: this.o.seat, seats: this.seats, state: Object.fromEntries([...this.values].filter(([, x]) => x.value !== null).map(([k, x]) => [k, x.value])) };
  }
  /** What was taken away is remembered only so an older message can't bring it back; the oldest of these go first. */
  private keep(key: string, x: { value: unknown; n: number; seat: number }) {
    this.values.set(key, x);
    if (this.values.size <= L.keys * 2) return;
    const gone = [...this.values].filter(([, v]) => v.value === null).sort((a, b) => a[1].n - b[1].n)[0];
    if (gone) this.values.delete(gone[0]);
  }
  private changed() {
    this.tell?.(this.snapshot());
  }
  /** The app is up: it hears everything from now on, starting with how things are. */
  listen(tell: (m: ToApp) => void): () => void {
    this.tell = tell;
    this.changed();
    return () => void (this.tell === tell && (this.tell = null));
  }
  setSeats(seats: number[]) {
    const next = [...seats].sort((a, b) => a - b);
    if (next.join() === this.seats.join()) return;
    this.seats = next;
    this.changed();
  }
  /** Asks the others how things are now (just joined, or the connection came back). */
  catchUp() {
    this.put({ k: 'ask' });
  }

  /** What the app asked for: `{ set: [key, value] }` or `{ say: anything small }`. */
  fromApp(write: unknown): AppAnswer {
    const w = write as { set?: unknown; say?: unknown } | null;
    if (!w || typeof w !== 'object') return { ok: false, why: 'unknown' };
    if (!this.often(this.sent, L.perSecond)) return { ok: false, why: 'too-many' };
    if ('say' in w) {
      if (size(w.say) > L.sayMaxBytes) return { ok: false, why: 'too-big' };
      this.put({ k: 'say', d: w.say });
      return { ok: true, value: true };
    }
    if (!Array.isArray(w.set) || typeof w.set[0] !== 'string') return { ok: false, why: 'unknown' };
    const [key, value = null] = w.set as [string, unknown];
    if (!key || key.length > L.keyMax) return { ok: false, why: 'too-big' };
    if (!this.fits(key, value)) return { ok: false, why: 'too-big' };
    this.keep(key, { value, n: (this.clock += 1), seat: this.o.seat });
    this.put({ k: 'set', e: [[key, value, this.clock, this.o.seat]] });
    this.changed();
    return { ok: true, value: true };
  }
  private fits(key: string, value: unknown): boolean {
    if (size(value) > L.valueMaxBytes) return false;
    if (value === null) return true;
    let all = size(value);
    let n = 1;
    for (const [k, x] of this.values) if (k !== key && x.value !== null) (all += size(x.value)), (n += 1);
    return n <= L.keys && all <= L.stateMaxBytes;
  }

  /** A message from the copy in `seat`; anything that isn't exactly right is left out. */
  hear(raw: unknown, seat: number) {
    const m = readWire(raw);
    if (!m || m.id !== this.o.id || seat === this.o.seat || !this.seats.includes(seat)) return;
    const list = this.heard.get(seat) ?? [];
    this.heard.set(seat, list);
    if (!this.often(list, L.heardPerSecond)) return;
    if (m.k === 'say') {
      if (size(m.d) <= L.sayMaxBytes) this.tell?.({ said: m.d, from: seat });
    } else if (m.k === 'ask') this.answer(seat);
    else if (m.k === 'set' || m.k === 'all') {
      if (m.k === 'all') this.answered = this.now();
      let any = false;
      for (const e of Array.isArray(m.e) ? m.e : []) {
        if (!Array.isArray(e)) continue;
        const [key, value, n, by] = e;
        // A change says its own seat; only what is handed on to someone new may name another.
        const from = m.k === 'set' ? seat : by;
        if (typeof key !== 'string' || !key || key.length > L.keyMax || !Number.isSafeInteger(n) || n < 1 || n > this.clock + 1_000_000 || !Number.isSafeInteger(from)) continue;
        const had = this.values.get(key);
        if ((had && (had.n > n || (had.n === n && had.seat >= from))) || !this.fits(key, value ?? null)) continue;
        this.keep(key, { value: value ?? null, n, seat: from });
        this.clock = Math.max(this.clock, n);
        any = true;
      }
      if (any) this.changed();
    }
  }
  /** One copy answers someone new: the lowest seat at once, the others only if nobody did. */
  private answer(asker: number) {
    if (!this.values.size) return;
    const at = this.now();
    const place = this.seats.filter((s) => s !== asker).indexOf(this.o.seat);
    const give = () => {
      if (place > 0 && this.answered >= at) return;
      let part: Entry[] = [];
      for (const [k, x] of this.values) {
        const e: Entry = [k, x.value, x.n, x.seat];
        if (part.length && size([...part, e]) > L.chunkBytes) {
          this.put({ k: 'all', e: part });
          part = [];
        }
        part.push(e);
      }
      this.put({ k: 'all', e: part });
    };
    if (place <= 0) give();
    else setTimeout(give, place * 400);
  }
}

/** Two copies on one screen, for a developer trying their app and for staff checking it: the same rules, no call. */
export function twoCopies(): [Shared, Shared] {
  const pair: Shared[] = [];
  const make = (seat: number, other: number) => new Shared({ id: 'try', seat, seats: [1, 2], send: (raw) => void setTimeout(() => pair[other]?.hear(raw, seat), 0) });
  pair.push(make(1, 1), make(2, 0));
  return pair as [Shared, Shared];
}

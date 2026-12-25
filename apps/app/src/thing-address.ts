/**
 * The one thing a screen shows (a YuhLesson, an event, a YuhSpace) belongs in the address as well: /home/lessons/course?id=…
 * So a refresh, a saved link, the browser's Back and Forward, signing in on the way and "continue where you left off" all
 * lead to that same thing, never to an empty page. A file that remembers a chosen thing says so here with keepsThing().
 */
import { addressNow } from './address-now';
import { screen, screenForPath } from './nav';

export type ThingWords = Record<string, string>;
type Thing = { get: () => ThingWords | null; set: (words: URLSearchParams) => void };
const things = new Map<string, Thing>();
const waiting = new Set<() => void>();
/** A screen's file may load after the screen opened: then its address is read again. */
export function onThings(f: () => void): () => void {
  waiting.add(f);
  return () => void waiting.delete(f);
}

/** `get`: what is open, as the address says it. `set`: chooses it from an address. One already chosen always wins over a cold address. */
export function keepsThing(screens: string | readonly string[], thing: Thing): void {
  for (const id of typeof screens === 'string' ? [screens] : screens) {
    things.set(id, thing);
    const at = addressNow();
    if (at?.search && !thing.get() && screenForPath(at.pathname)?.id === id) thing.set(new URLSearchParams(at.search));
  }
  // Never while something is being drawn.
  if (waiting.size) queueMicrotask(() => waiting.forEach((f) => f()));
}

/** One thing with one ID of its own kind; anything else in the address is ignored. */
export function oneThing(kind: string, get: () => string | null, set: (id: string) => void): Thing {
  const ok = new RegExp(`^${kind}_[A-Za-z0-9]{1,40}$`);
  return {
    get: () => {
      const id = get();
      return id ? { id } : null;
    },
    set: (words) => {
      const id = words.get('id');
      if (id && ok.test(id)) set(id);
    },
  };
}

/** A screen's address with what is open on it. */
export function addressOf(id: string): string {
  const words = things.get(id)?.get();
  return `${screen(id).path}${words ? `?${new URLSearchParams(words)}` : ''}`;
}

/** The address says another thing than the one that is open: the way it should read, else null. */
export function addressToPutRight(id: string, search: string): string | null {
  const words = things.get(id)?.get();
  if (!words) return null;
  const at = new URLSearchParams(search);
  return Object.entries(words).every(([k, v]) => at.get(k) === v) ? null : addressOf(id);
}

/** Back, Forward or a return to an address: opens the thing it names. True when that is another one than before. */
export function chooseFromAddress(id: string, search: string): boolean {
  const thing = things.get(id);
  if (!thing || !search) return false;
  const was = JSON.stringify(thing.get());
  thing.set(new URLSearchParams(search));
  return JSON.stringify(thing.get()) !== was;
}

/**
 * A form that changes something names it in its address too: a refresh in the middle of changing a course must come back to
 * that course, never to an empty form that would make a second one. BeingChanged loads it again.
 */
export function changes<T extends { id: string }>(screenId: string, kind: string): { choose: (t: T | null) => void; chooseId: (id: string) => void; now: () => T | null; id: () => string | null } {
  let thing: T | null = null;
  let id: string | null = null;
  const chooseId = (x: string) => {
    if (x !== id) thing = null;
    id = x;
  };
  keepsThing(screenId, oneThing(kind, () => id, chooseId));
  return { chooseId, choose: (t) => void ((thing = t), (id = t?.id ?? null)), now: () => thing, id: () => id };
}

/** Several things a screen needs at once (an ad and the business it is for), each under its own word. */
export function severalThings(parts: Record<string, readonly [kind: string, get: () => string | null, set: (id: string) => void]>): Thing {
  return {
    get: () => {
      const words = Object.entries(parts).flatMap(([word, [, get]]) => {
        const id = get();
        return id ? [[word, id] as const] : [];
      });
      return words.length ? Object.fromEntries(words) : null;
    },
    set: (words) => {
      for (const [word, [kind, , set]] of Object.entries(parts)) {
        const id = words.get(word);
        if (id && new RegExp(`^${kind}_[A-Za-z0-9]{1,40}$`).test(id)) set(id);
      }
    },
  };
}

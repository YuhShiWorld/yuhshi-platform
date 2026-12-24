/**
 * The door to YuhDrop for every other place (claude/build-split-m1-m5.md, "Doors between sessions"):
 *
 *   <DropCard id={dropId} />     the card for one drop (components/DropCard.tsx), taking only its id
 *   loadDrop(session, id)        what a drop's card shows, from YuhShi; offline, from what this phone kept
 *   openDrop(id)                 opens the drop in YuhVids, wherever it is asked from
 *
 * A YuhDrop is a whole call kept as a set of YuhBits (open build list B8): it says where it came from (From a YuhHop,
 * YuhPub, YuhGo or G-YuhGo, in that order everywhere) with the countries' flags. A drop that was withdrawn, removed or
 * that this person may not see never shows its picture or words, only that it isn't available.
 */
import type { AppSession } from './session';

/** The call kinds a drop comes from, in the order they are named everywhere (rule 37). */
export const DROP_KINDS = ['yuhhop', 'yuhpub', 'yuhgo', 'g-yuhgo'] as const;
export type DropKind = (typeof DROP_KINDS)[number];
/** The Yuh names, the same in every language. */
export const DROP_KIND_NAMES: Readonly<Record<DropKind, string>> = { yuhhop: 'YuhHop', yuhpub: 'YuhPub', yuhgo: 'YuhGo', 'g-yuhgo': 'G-YuhGo' };

/** What `GET /v1/drops/{id}` answers. `still` is the id of the video whose still is the drop's picture. */
export type DropSummary = {
  id: string;
  code: string;
  kind: DropKind;
  countries: string[];
  title: string | null;
  starter: { userId: string; displayName: string | null; username: string | null } | null;
  still: string | null;
  seconds: number;
  parts: number;
  available: boolean;
  reason?: 'withdrawn' | 'removed' | 'not-visible' | null;
};

/** What a card shows: the drop, a drop that isn't there to show (and why), still loading, or a problem to try again. */
export type DropView =
  | { state: 'loading' }
  | { state: 'ready'; drop: DropSummary }
  | { state: 'gone'; reason: 'withdrawn' | 'unavailable' }
  | { state: 'problem'; offline: boolean };

const cache = new Map<string, DropView>();
let cacheFor: string | null = null;

function keyOf(id: string): string {
  return `drop:${id}`;
}

/** Only the countries the register knows, each once, in the order given; never more than the call had. */
export function cleanCountries(list: readonly string[]): string[] {
  const out: string[] = [];
  for (const c of list) {
    const code = c.toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !out.includes(code)) out.push(code);
  }
  return out;
}

/** Turns the server's answer into what a card may show. Withdrawn wins over everything; nothing else is shown when gone. */
export function viewOf(d: DropSummary | null): DropView {
  if (!d) return { state: 'gone', reason: 'unavailable' };
  if (!DROP_KINDS.includes(d.kind)) return { state: 'gone', reason: 'unavailable' };
  if (d.reason === 'withdrawn') return { state: 'gone', reason: 'withdrawn' };
  if (!d.available) return { state: 'gone', reason: 'unavailable' };
  return { state: 'ready', drop: { ...d, countries: cleanCountries(d.countries) } };
}

/** A drop's card, from YuhShi; offline, the copy this phone kept (never another account's). */
export async function loadDrop(session: AppSession, id: string, force = false): Promise<DropView> {
  const me = session.getSnapshot().me?.userId ?? null;
  if (me !== cacheFor) {
    cache.clear();
    cacheFor = me;
  }
  const known = cache.get(id);
  if (known && known.state !== 'problem' && !force) return known;
  const r = await session.api.get<DropSummary>(`/v1/drops/${encodeURIComponent(id)}`);
  let view: DropView;
  if (r.ok) {
    view = viewOf(r.data);
    void session.keep(keyOf(id), view.state === 'ready' ? view.drop : null);
  } else if (r.status === 404 || r.status === 410) {
    view = { state: 'gone', reason: r.status === 410 ? 'withdrawn' : 'unavailable' };
    void session.keep(keyOf(id), null);
  } else {
    const offline = r.kind === 'offline';
    const kept = await session.kept<DropSummary | null>(keyOf(id));
    view = kept ? viewOf(kept) : { state: 'problem', offline };
  }
  if (cacheFor === me) cache.set(id, view);
  return view;
}

/** The words a screen reader hears for a card: the kind, the countries' names and the title or who started it. */
export function dropLabel(d: DropSummary, from: string, countryName: (code: string) => string, someone: string): string {
  const who = d.title ?? d.starter?.displayName ?? (d.starter?.username ? `@${d.starter.username}` : someone);
  const places = d.countries.map(countryName).join(', ');
  return [from, places, who].filter(Boolean).join('. ');
}

type Listener = (id: string) => void;
let host: Listener | null = null;
let waiting: string | null = null;
/** Opens a drop over everything. Asked before the app's drop host is ready, it opens as soon as it is. */
export function openDrop(id: string): void {
  if (host) host(id);
  else waiting = id;
}
/** Listened to once, by the drop host (calls/DropHost.tsx), which is always there. */
export function onDropRequest(l: Listener): () => void {
  host = l;
  if (waiting) {
    const id = waiting;
    waiting = null;
    l(id);
  }
  return () => {
    if (host === l) host = null;
  };
}

let asker: Listener | null = null;
let asked: string | null = null;
/** From its notice: the question of one drop, "say yes or remove me". Answered meanwhile, the drop itself opens. */
export function openDropAsk(id: string): void {
  if (asker) asker(id);
  else asked = id;
}
/** Listened to once, by the drop host. */
export function onDropAsk(l: Listener): () => void {
  asker = l;
  if (asked) {
    const id = asked;
    asked = null;
    l(id);
  }
  return () => {
    if (asker === l) asker = null;
  };
}

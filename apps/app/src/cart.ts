/**
 * YuhCart from any screen (owner, 2026-12-23; claude/build-split-m1-m5.md, "Doors between sessions";
 * registers/billing.v1.json cart):
 *
 *   addToCart({ kind: 'listing', id: item.id })   'added', 'already' or 'full'; a ticket also takes `qty`
 *   inCart('listing', item.id)                    is it in there?
 *   cartCount()                                   how many things
 *   openCart()                                    opens YuhCart
 *   useCart()                                     the same inside a screen, kept fresh
 *
 * Ready-made parts for a screen: `AddToCart` and `CartButton` in components/CartButton.tsx. Only what the register's
 * `cart.kinds` allows: never anything that renews, gifts or YuhWork. Works offline: changes are kept on the device and
 * sent when there is a connection. No reminders, countdowns or suggestions about a cart, anywhere.
 */
import { useSyncExternalStore } from 'react';
import { billing as B, type CartKind } from '@yuhshi/registers/billing';
import type { Missing, PricedItem } from './pay';
import type { Platform } from './platform';
import type { AppSession } from './session';

export type CartItem = PricedItem & { state: 'in' | 'later'; /** Changed here and not sent yet. */ waiting?: boolean };
type Change = { kind: CartKind; id: string; qty: number; state: 'in' | 'later' | 'gone'; at: string; title?: string };
type View = { items: CartItem[]; open: boolean; test: boolean; missing: Missing[]; small?: boolean; together?: boolean; currency?: string; usdMinor?: number; dollarsOnly?: boolean; smallestMinor?: number };
type Kept = { view: View | null; changes: Change[]; changedAt: number };
export type Cart = {
  items: CartItem[];
  /** Today's total of what can be bought. Null while a price isn't known yet. */
  totalMinor: number | null;
  open: boolean;
  test: boolean;
  missing: Missing[];
  /** The money every price here is in, its total in US dollars where that is another currency, and the least a partner takes. */
  currency: string;
  usdMinor?: number;
  dollarsOnly?: boolean;
  smallestMinor?: number;
  /** The whole total is too small for any payment partner. */
  small: boolean;
  /** Off when staff switched paying together off: each thing is then bought on its own. */
  together: boolean;
  /** Nothing is known yet: neither from this device nor from YuhShi. */
  loading: boolean;
  /** Changes made here still have to reach YuhShi. */
  waiting: boolean;
  problem: 'offline' | 'failed' | null;
};

const KEY = 'cart';
const keyOf = (i: { kind: string; id: string }) => `${i.kind}:${i.id}`;
const EMPTY: Cart = { items: [], totalMinor: 0, open: true, test: false, missing: [], currency: 'USD', small: false, together: true, loading: true, waiting: false, problem: null };

let session: AppSession | null = null;
let platform: Platform | null = null;
let off: (() => void) | null = null;
let me: string | null = null;
let connection: string | null = null;
let view: View | null = null;
let changes: Change[] = [];
let problem: Cart['problem'] = null;
let sending: Promise<void> | null = null;
let restored: Promise<void> = Promise.resolve();
let now: Cart = EMPTY;
const listeners = new Set<() => void>();

/** What the person sees: what YuhShi last said, with the changes made here on top. */
function show(): void {
  const items = new Map<string, CartItem>((view?.items ?? []).map((i) => [keyOf(i), i]));
  for (const c of changes) {
    const was = items.get(keyOf(c));
    if (c.state === 'gone') items.delete(keyOf(c));
    else
      items.set(keyOf(c), {
        // Another number of tickets may be fine again: the server says so.
        ...(was ?? { kind: c.kind, id: c.id, title: c.title ?? null }),
        qty: c.qty,
        state: c.state,
        waiting: true,
        ...(was?.unitMinor === undefined ? {} : { amountMinor: was.unitMinor * c.qty }),
      });
  }
  const list = [...items.values()];
  const paying = list.filter((i) => i.state === 'in' && !i.problem);
  now = {
    items: list,
    totalMinor: paying.some((i) => i.amountMinor === undefined) ? null : paying.reduce((n, i) => n + i.amountMinor!, 0),
    open: view?.open ?? true,
    test: view?.test ?? false,
    missing: view?.missing ?? [],
    currency: view?.currency ?? 'USD',
    // Of the server's total, so only while nothing has changed here since.
    ...(changes.length ? {} : { usdMinor: view?.usdMinor, dollarsOnly: view?.dollarsOnly }),
    smallestMinor: view?.smallestMinor,
    small: !changes.length && !!view?.small,
    together: view?.together !== false,
    loading: !view && !changes.length && !problem,
    waiting: changes.length > 0,
    problem,
  };
  listeners.forEach((l) => l());
}
function keep(): void {
  void session?.keep(KEY, { view, changes, changedAt: Date.now() } satisfies Kept);
}

/** Sends what changed here, or asks how the cart stands. One at a time; what changes meanwhile goes next. */
function talk(opened = false): Promise<void> {
  // Asked while another answer is on its way: what changed since the last look comes with the next one.
  if (sending && opened) return sending.then(() => talk(true));
  if (sending) return sending;
  const run = (async () => {
    await restored;
    const s = session;
    const who = me;
    if (!s || !who) return;
    for (;;) {
      const sent = [...changes];
      const r = sent.length ? await s.api.post<View & { refused: Array<{ kind: CartKind; id: string }> }>('/v1/me/cart/changes', { changes: sent.map(({ title: _title, ...c }) => c) }) : await s.api.get<View>(opened ? '/v1/me/cart?opened=1' : '/v1/me/cart');
      if (me !== who) return;
      if (r.ok) {
        view = { items: r.data.items, open: r.data.open, test: r.data.test, missing: r.data.missing, small: r.data.small, together: r.data.together, currency: r.data.currency, usdMinor: r.data.usdMinor, dollarsOnly: r.data.dollarsOnly, smallestMinor: r.data.smallestMinor };
        changes = changes.filter((c) => !sent.includes(c));
        problem = null;
      } else {
        // Changes YuhShi can't take are dropped rather than sent for ever; without an answer they wait.
        if (r.kind === 'refused' && r.status === 422) changes = changes.filter((c) => !sent.includes(c));
        problem = r.kind === 'offline' ? 'offline' : 'failed';
      }
      show();
      keep();
      if (!r.ok || !changes.length) return;
    }
  })().finally(() => {
    if (sending === run) sending = null;
  });
  sending = run;
  return run;
}

/** Another person signed in, or nobody: nothing of the last one's cart stays in sight or on the device. */
function whoIsIt(): void {
  const snap = session!.getSnapshot();
  const id = snap.me?.userId ?? null;
  if (id !== me) {
    const before = me;
    me = id;
    view = null;
    // Put in while the app was still opening: theirs.
    if (before) changes = [];
    problem = null;
    show();
    if (before && !id) void platform!.openStore().then((store) => store.delete('data', `${before}:${KEY}`)).catch(() => undefined);
    sending = null;
    if (id) {
      restored = session!.kept<Kept>(KEY).then((k) => {
        // Kept on the device as long as on YuhShi: 90 days after the last change.
        if (me !== id || !k || Date.now() - k.changedAt > B.cart.keepDays * 86_400_000) return;
        view ??= k.view;
        // What was changed while this was being read is newer.
        changes = [...k.changes.filter((c) => !changes.some((x) => keyOf(x) === keyOf(c))), ...changes];
        show();
      });
      void talk();
    }
  } else if (id && snap.connection !== connection && snap.connection !== 'offline') void talk();
  connection = snap.connection;
}

/** Called by the checkout's host. The first call connects; the cart then follows whoever is signed in. */
export function connectCart(s: AppSession, p: Platform): void {
  if (session === s) return;
  // Something put in before the app was ready is kept for whoever turns out to be signed in.
  const early = session ? [] : changes;
  off?.();
  session = s;
  platform = p;
  me = null;
  connection = null;
  view = null;
  changes = [];
  sending = null;
  off = s.subscribe(whoIsIt);
  whoIsIt();
  if (early.length) {
    changes = [...changes, ...early];
    show();
  }
}

function change(c: Omit<Change, 'at'>): void {
  changes = [...changes.filter((x) => keyOf(x) !== keyOf(c)), { ...c, at: new Date().toISOString() }];
  show();
  keep();
  void talk();
}
const find = (kind: CartKind, id: string) => now.items.find((i) => i.kind === kind && i.id === id);
const room = (state: 'in' | 'later') => now.items.filter((i) => i.state === state).length < (state === 'in' ? B.cart.max : B.cart.laterMax);

/** Puts something in YuhCart. Its name, when given, shows until the server has said more (offline). */
export function addToCart({ kind, id, qty, title }: { kind: CartKind; id: string; qty?: number; title?: string }): 'added' | 'already' | 'full' {
  const was = find(kind, id);
  if (was?.state === 'in' && (qty === undefined || qty === was.qty)) return 'already';
  if (was?.state !== 'in' && !room('in')) return 'full';
  change({ kind, id, qty: qty ?? was?.qty ?? 1, state: 'in', ...(title ? { title } : {}) });
  return 'added';
}
export function removeFromCart(kind: CartKind, id: string): void {
  const was = find(kind, id);
  if (was) change({ kind, id, qty: was.qty, state: 'gone' });
}
/** Out of the total, kept in YuhCart's own list below it. */
export function saveForLater(kind: CartKind, id: string): 'saved' | 'full' {
  const was = find(kind, id);
  if (was && !room('later')) return 'full';
  if (was) change({ kind, id, qty: was.qty, state: 'later', ...(was.title ? { title: was.title } : {}) });
  return 'saved';
}
/** Undo for Remove and Save for later: exactly as it was. */
export function putBack({ kind, id, qty, state, title }: CartItem): void {
  change({ kind, id, qty, state, ...(title ? { title } : {}) });
}
export function setHowMany(kind: CartKind, id: string, qty: number): void {
  const was = find(kind, id);
  if (was && qty >= 1 && qty !== was.qty) change({ kind, id, qty, state: was.state, ...(was.title ? { title: was.title } : {}) });
}
export const inCart = (kind: CartKind, id: string): boolean => find(kind, id)?.state === 'in';
export const cartCount = (): number => now.items.filter((i) => i.state === 'in').length;
/** `opened`: the person is looking at it, so what changed is shown now and not again. */
export const refreshCart = (opened = false): Promise<void> => talk(opened);
export function emptyCart(): CartItem[] {
  const all = now.items;
  for (const i of all) removeFromCart(i.kind, i.id);
  return all;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function useCart(): Cart {
  return useSyncExternalStore(subscribe, () => now, () => now);
}

type Opener = () => void;
const openers: Opener[] = [];
let asked = false;
/** Opens YuhCart. Asked before the app is ready, it opens as soon as it is. */
export function openCart(): void {
  if (openers[0]) openers[0]();
  else asked = true;
}
/** Listened to by the checkout's host. */
export function onOpenCart(open: Opener): () => void {
  openers.push(open);
  if (asked) {
    asked = false;
    open();
  }
  return () => {
    const at = openers.indexOf(open);
    if (at >= 0) openers.splice(at, 1);
  };
}

/**
 * Navigation inside the app (Navigation Framework, L16), built only from registers/navigation.v1.json:
 * a history per tab, Back that always has somewhere to go, links that build their parent chain, and a
 * real address for every screen on the web.
 */
import { navigation } from '@yuhshi/registers';

/**
 * The bottom bar (HOME, owner 2026-12-19, LOCKED): YuhHome, YuhWorld, the ＋ Start a menu (an action, not a tab),
 * Keep ups and Profile. The first tab keeps its code name `discover`; its home is YuhHome (`tab.home`) and the video
 * viewer, YuhVids, opens on it (`tab.discover`). The register's rule test holds the tabs to exactly these.
 */
export type Tab = 'discover' | 'world' | 'keepups' | 'profile';
export const TABS = navigation.tabs as readonly Tab[];

export interface AppScreen {
  id: string;
  tab: Tab | null;
  parent: string | null;
  path: string;
  title: string;
  back: string;
  needs: readonly string[];
  /** Opens over the screen it was opened from, in that tab, so Back returns there (Notifications). */
  over: boolean;
}

export const SCREENS: ReadonlyMap<string, AppScreen> = new Map(
  (navigation.screens as ReadonlyArray<{ id: string; tab: string | null; parent: string | null; path?: string; title: Record<string, string>; back: string; needs: readonly string[]; over?: string }>)
    .filter((s) => s.path)
    .map((s) => [s.id, { id: s.id, tab: s.tab as Tab | null, parent: s.parent, path: s.path!, title: s.title.en!, back: s.back, needs: s.needs, over: !!s.over }]),
);

export function screen(id: string): AppScreen {
  const s = SCREENS.get(id);
  if (!s) throw new Error(`Screen ${id} is not in the navigation register`);
  return s;
}

/** A tab's home screen: YuhHome for the first tab (HOME), `tab.<tab>` for the others. */
export const tabHome = (tab: Tab) => (tab === 'discover' ? 'tab.home' : `tab.${tab}`);

export interface NavState {
  tab: Tab;
  stacks: Record<Tab, string[]>;
}

export function initialNav(tab: Tab = 'discover'): NavState {
  return { tab, stacks: Object.fromEntries(TABS.map((t) => [t, [tabHome(t)]])) as Record<Tab, string[]> };
}

export function current(state: NavState): string {
  const stack = state.stacks[state.tab];
  return stack[stack.length - 1]!;
}

/** The chain from the tab home down to a screen, so a link straight to a deep screen still has a way back. */
export function chainTo(id: string): string[] {
  const chain: string[] = [];
  let cur: AppScreen | undefined = SCREENS.get(id);
  while (cur) {
    chain.unshift(cur.id);
    cur = cur.parent ? SCREENS.get(cur.parent) : undefined;
  }
  return chain;
}

/** Opens a screen in its own tab, keeping what is already open above its parent. */
export function open(state: NavState, id: string): NavState {
  const s = screen(id);
  if (s.over) {
    // Opens over where it was opened from, in that tab; open again from deeper in the same stack, it moves up to there.
    const here = state.stacks[state.tab];
    const at = here.lastIndexOf(id);
    const next = at >= 0 ? here.slice(0, at + 1) : [...here, id];
    return { ...state, stacks: { ...state.stacks, [state.tab]: next.length > navigation.historyPerTab ? [next[0]!, ...next.slice(next.length - navigation.historyPerTab + 1)] : next } };
  }
  const tab = s.tab ?? state.tab;
  const stack = state.stacks[tab];
  let next: string[];
  const parentAt = s.parent ? stack.lastIndexOf(s.parent) : -1;
  if (stack[stack.length - 1] === id) next = stack;
  else if (parentAt >= 0) next = [...stack.slice(0, parentAt + 1), id];
  else next = chainTo(id);
  if (next.length > navigation.historyPerTab) next = [next[0]!, ...next.slice(next.length - navigation.historyPerTab + 1)];
  return { tab, stacks: { ...state.stacks, [tab]: next } };
}

/** Back: one step up within the tab. Null at a tab home, where Back leaves the app as the platform does. */
export function back(state: NavState): NavState | null {
  const stack = state.stacks[state.tab];
  if (stack.length <= 1) return null;
  return { ...state, stacks: { ...state.stacks, [state.tab]: stack.slice(0, -1) } };
}

/** Choosing a tab returns to where you were in it; choosing the tab you are on goes to its top. */
export function switchTab(state: NavState, tab: Tab): NavState {
  if (tab === state.tab) return { ...state, stacks: { ...state.stacks, [tab]: [tabHome(tab)] } };
  return { ...state, tab };
}

/** Addresses that moved (YuhPassport went into World): an old link or bookmark still lands in the right place. */
const MOVED: ReadonlyMap<string, string> = new Map((navigation.moved as ReadonlyArray<{ from: string; to: string }>).map((m) => [m.from, m.to]));

/** The screen for an address, or null for an address the app does not have ("not found", never a blank page). */
export function screenForPath(path: string): AppScreen | null {
  const raw = path.replace(/\/+$/, '') || '/';
  const clean = MOVED.get(raw) ?? raw;
  if (clean === '/') return screen(tabHome('discover'));
  for (const s of SCREENS.values()) if (s.path === clean) return s;
  return null;
}

export function navForPath(path: string): NavState | null {
  const s = screenForPath(path);
  if (!s || !s.tab) return null;
  return open(initialNav(s.tab), s.id);
}

/** Screens kept alive per tab, from the register's performance budgets (fewer on Lite). */
export function keepAlive(lite: boolean): number {
  return navigation.performance.keepAliveScreensPerTab[lite ? 'lite' : 'full'];
}

/** Continue where you left off (L16 section 10): the screen kept for a short while, never a sensitive one. */
const CONTINUE = navigation.continue as { minutes: number; never: readonly string[] };
export const CONTINUE_MINUTES = CONTINUE.minutes;

export function keepsPlace(id: string): boolean {
  return !CONTINUE.never.some((p) => id === p || id.startsWith(`${p}.`));
}

/** The saved place to return to, or null if it is too old, unknown or never kept. */
export function placeToReturn(saved: string | null, now: number): NavState | null {
  if (!saved) return null;
  try {
    const { path, at } = JSON.parse(saved) as { path?: unknown; at?: unknown };
    if (typeof path !== 'string' || typeof at !== 'number' || now - at > CONTINUE.minutes * 60_000 || now < at) return null;
    const bare = path.split('?')[0]!;
    const s = screenForPath(bare);
    if (!s || !keepsPlace(s.id)) return null;
    return navForPath(bare);
  } catch {
    return null;
  }
}

/** Screens Jump to can open: every live screen with an address and a tab. */
export function jumpTargets(): AppScreen[] {
  return [...SCREENS.values()].filter((s) => s.tab);
}

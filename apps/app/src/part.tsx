/**
 * The parts of YuhShi that come when they are first opened (YuhShi Lite, Master Blueprint P-F: "a small core, services on
 * demand"). The first download holds only what the first screen needs; every other screen is a part.
 *
 * A part that doesn't arrive never takes the app down: its place says so with Try again, and it is asked for again by itself
 * when the connection is back. When it fails twice with a connection, YuhShi was updated while it was open and the old part is
 * gone, so it offers to open YuhShi again (the address keeps the place, rule "every-door"). `React.lazy` alone keeps a
 * failed part failed until then, and with nothing to catch it the whole page went empty.
 */
import { lazy, useEffect, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react';
import { known, noting } from './kept-parts';
import { PartMissing } from './components/PartMissing';

export type Part<P> = ComponentType<P> & { /** Brings the part here without showing it; false when it can't come now. */ load: () => Promise<boolean> };

export function part<P extends object>(
  /** File and name, so a kept part is found again after an update (kept-parts.ts). */
  id: string,
  from: () => Promise<ComponentType<P>>,
  /** `over`: it stands over a screen (a player, a sheet), so what is missing is said in a sheet that can be closed. `silent`: nothing anyone asked for (an ad), so nothing is said. */
  { over = false, silent = false }: { over?: boolean; silent?: boolean } = {},
): Part<P> {
  const listeners = new Set<() => void>();
  let missed = 0;
  let missing = false;
  let now: LazyExoticComponent<ComponentType<P>> = make();

  function make() {
    return lazy(async () => {
      try {
        const it = await noting(id, from);
        missed = 0;
        return { default: it };
      } catch {
        missed += 1;
        missing = true;
        return { default: Missing };
      }
    });
  }
  function again() {
    if (!missing) return;
    missing = false;
    now = make();
    for (const tell of listeners) tell();
  }
  function Missing(props: P) {
    useEffect(() => {
      if (typeof window === 'undefined' || !window.addEventListener) return;
      window.addEventListener('online', again);
      return () => window.removeEventListener('online', again);
    }, []);
    return silent ? null : <PartMissing over={over} twice={missed > 1} onAgain={again} onClose={(props as { onClose?: () => void }).onClose} />;
  }
  function Shown(props: P) {
    const Now = useSyncExternalStore(
      (tell) => {
        listeners.add(tell);
        return () => listeners.delete(tell);
      },
      () => now,
      () => now,
    ) as unknown as ComponentType<P>;
    return <Now {...props} />;
  }
  const load = () => noting(id, from).then(() => (again(), true), () => false);
  known.set(id, load);
  return Object.assign(Shown, { load });
}

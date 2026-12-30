/** Which YuhSpace the status page shows; kept in the address, so a refresh or a notice comes back to it. */
import { keepsThing, oneThing } from './thing-address';
import type { Navigate } from './screens/Shell';

let chosen: string | null = null;
keepsThing('world.space-status', oneThing('spc', () => chosen, (id) => (chosen = id)));
export const statusSpace = (): string | null => chosen;
export function openSpaceStatus(nav: Navigate, id: string): void {
  chosen = id;
  nav.open('world.space-status');
}

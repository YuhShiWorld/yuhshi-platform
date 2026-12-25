/** Which Fusion Moment YuhPassport opens at: from a notice, or from the end of a YuhShi. In a file of its own, so opening one never loads the page. */
import type { Navigate } from './screens/Shell';
import { keepsThing, oneThing } from './thing-address';

let moment: string | null = null;
const known = (id: string | null) => (/^xch_[A-Za-z0-9]{1,40}$/.test(id ?? '') ? id : null);
export function openMoment(nav: Navigate, id: string): void {
  moment = known(id);
  nav.open('world.passport');
}
export const momentAsked = (): string | null => moment;
/** The one open now, so a refresh comes back to it; null once it is closed. */
export const momentOpen = (id: string | null): void => void (moment = id);

keepsThing('world.passport', oneThing('xch', () => moment, (id) => void (moment = id)));

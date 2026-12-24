/**
 * Whether a permission card ("Your camera is off for YuhShi", or why it is needed) is open over the screen. Never two
 * notices at once (rule 72): a call's check-in waits until the card is gone.
 */
import { useSyncExternalStore } from 'react';

let open = false;
const heard = new Set<() => void>();

export function setPermissionCard(shown: boolean): void {
  if (open === shown) return;
  open = shown;
  heard.forEach((f) => f());
}

const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

export const usePermissionCard = (): boolean => useSyncExternalStore(listen, () => open, () => open);

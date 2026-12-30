'use client';
/** The country chosen anywhere on the home page, so it is chosen once: the passport's empty place and the pledge share it. Kept nowhere. */
import { useSyncExternalStore } from 'react';

let place = '';
const heard = new Set<() => void>();
export function choosePlace(code: string): void {
  place = code;
  heard.forEach((f) => f());
}
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export const useChosenPlace = (): string => useSyncExternalStore(listen, () => place, () => '');

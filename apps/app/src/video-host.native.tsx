/** Phones move a player between views by themselves, so there is no box to move (video-deck.tsx). */
import type { ReactNode } from 'react';

export type Host = HTMLElement;
export const hostBox = (): Host | null => null;
export const Hosted = (_: { host: Host; children: ReactNode }): ReactNode => null;

/** The one box a browser's <video> lives in: it moves between places whole, so the video never loads again (video-deck.tsx). */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type Host = HTMLElement;
export function hostBox(): Host | null {
  if (typeof document === 'undefined') return null;
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%';
  return box;
}
export const Hosted = ({ host, children }: { host: Host; children: ReactNode }): ReactNode => createPortal(children, host);

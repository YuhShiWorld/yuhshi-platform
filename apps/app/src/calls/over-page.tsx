/** Drawn over the whole page in a browser, above every screen, bar and floating window, while the page stays usable. */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const OverPage = ({ children }: { children: ReactNode }): ReactNode => (typeof document === 'undefined' ? children : createPortal(children, document.body));
